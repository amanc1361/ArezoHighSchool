package exams

import (
	"arezo/internal/access"
	"arezo/internal/questions"
	"arezo/migrations"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"errors"
	_ "github.com/lib/pq"
	"os"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"
)

func TestDraftAndPublication(t *testing.T) {
	url := os.Getenv("AREZO_TEST_DATABASE_URL")
	if url == "" {
		t.Skip("requires isolated database")
	}
	ctx := context.Background()
	db, e := sql.Open("postgres", url)
	if e != nil {
		t.Fatal(e)
	}
	defer db.Close()
	if e = migrations.Apply(ctx, db, true); e != nil {
		t.Fatal(e)
	}
	exec := func(q string, args ...any) {
		t.Helper()
		if _, err := db.Exec(q, args...); err != nil {
			t.Fatal(err)
		}
	}
	center := "exam-scope-" + strconv.FormatInt(time.Now().UnixNano(), 10)
	exec("INSERT INTO centers(slug,title,description,position,candidate_groups_enabled) VALUES($1,'مرکز پذیرش آزمون','',99,true) ON CONFLICT DO NOTHING", center)
	exec("INSERT INTO center_policies(center) VALUES($1) ON CONFLICT DO NOTHING", center)
	exec("INSERT INTO center_features(center,feature) VALUES($1,'exam.participate') ON CONFLICT DO NOTHING", center)
	exec("INSERT INTO accounts(username,display_name,password_hash) VALUES('exam-author-test','طراح آزمون','unused'),('exam-publisher-test','ناشر آزمون','unused'),('exam-student-test','داوطلب آزمون','unused') ON CONFLICT DO NOTHING")
	exec(`INSERT INTO memberships(account_id,center,role,grants) SELECT a.id,$1,v.role,v.grants FROM (VALUES
 ('exam-author-test','teacher',ARRAY['exams.design','questions.design']),
 ('exam-publisher-test','deputy',ARRAY['exams.publish']),
 ('exam-student-test','student',ARRAY[]::text[])
 ) v(username,role,grants) JOIN accounts a USING(username) ON CONFLICT(account_id,center) DO UPDATE SET active=true,grants=EXCLUDED.grants`, center)
	uuid := func() string {
		t.Helper()
		var id string
		if e = db.QueryRow("SELECT gen_random_uuid()::text").Scan(&id); e != nil {
			t.Fatal(e)
		}
		return id
	}
	group := uuid()
	exec("INSERT INTO candidate_groups(center,id,title) VALUES($1,$2,$3)", center, group, "گروه "+group)
	exec("INSERT INTO candidate_group_members SELECT $1,$2,id FROM accounts WHERE username='exam-student-test'", center, group)
	exec("INSERT INTO candidate_group_features VALUES($1,$2,'exam.participate')", center, group)
	session := func(user string) []byte {
		token := user + center
		h := sha256.Sum256([]byte(token))
		exec("INSERT INTO sessions(token_hash,account_id,center,expires_at) SELECT $1,id,$2,$3 FROM accounts WHERE username=$4 ON CONFLICT(token_hash) DO UPDATE SET expires_at=EXCLUDED.expires_at", h[:], center, time.Now().Add(time.Hour), user)
		return h[:]
	}
	designer, publisher, student := session("exam-author-test"), session("exam-publisher-test"), session("exam-student-test")
	questionStore := questions.Postgres{DB: db}
	bank := questions.Service{Repository: questionStore}
	repo := Postgres{DB: db}
	s := Service{Repository: repo, Images: questionStore}
	image, _ := base64.StdEncoding.DecodeString("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jX1kAAAAASUVORK5CYII=")
	imageID, e := questionStore.Upload(ctx, designer, center, image)
	if e != nil {
		t.Fatal(e)
	}
	var courseID, topicID string
	if e = db.QueryRow("INSERT INTO education_catalog(center,kind,code,title) VALUES($1,'course',gen_random_uuid()::text,'هنر') RETURNING id", center).Scan(&courseID); e != nil {
		t.Fatal(e)
	}
	if e = db.QueryRow("INSERT INTO education_catalog(center,kind,code,title,parent_id,parent_kind) VALUES($1,'topic',gen_random_uuid()::text,'رنگ',$2,'course') RETURNING id", center, courseID).Scan(&topicID); e != nil {
		t.Fatal(e)
	}
	qcommand := questions.Command{RequestID: uuid(), Content: questions.Content{CourseID: courseID, TopicID: topicID, Prompt: "صورت اصلی", Choices: []string{"درست", "غلط"}, ImageID: imageID, Alt: "یک نقطه", Subject: "هنر", Topic: "رنگ", Skill: "تحلیل", Difficulty: "medium", Points100: 125, FixedOptions: true}, Key: 1}
	referenceCommand := questions.ReferenceCommand{RequestID: uuid(), Value: questions.ReferenceData{Title: "متن مشترک آزمون", Text: "مرجع نسخه اول"}}
	reference, e := bank.SaveReference(ctx, designer, center, "", referenceCommand)
	if e != nil {
		t.Fatal(e)
	}
	qcommand.Content.Reference = &reference.SharedReference
	question, e := bank.Save(ctx, designer, center, "", qcommand)
	if e != nil {
		t.Fatal(e)
	}
	loc, _ := time.LoadLocation("Asia/Tehran")
	command := Command{RequestID: uuid(), Content: Content{Title: "آزمون پذیرش", OpensLocal: time.Now().Add(time.Hour).In(loc).Format("2006-01-02T15:04"), ClosesLocal: time.Now().Add(2 * time.Hour).In(loc).Format("2006-01-02T15:04"), Minutes: 30, Groups: []string{group}, Users: []string{}, Questions: []Selection{{ID: question.ID, Version: 1}}}}

	// Structured versions now participate in the builder and publication snapshots.
	typed := questions.Command{RequestID: uuid(), Content: qcommand.Content, StructuredKey: json.RawMessage(`{"correct":["yes"]}`)}
	typed.Content.Kind = "single_choice"
	typed.Content.FormatVersion = 1
	typed.Content.Body = json.RawMessage(`{"options":[{"id":"no","text":"غلط"},{"id":"yes","text":"درست"}],"fixedOrder":true}`)
	typedQuestion, err := bank.Save(ctx, designer, center, "", typed)
	if err != nil {
		t.Fatal(err)
	}
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		t.Fatal(err)
	}
	actor, err := access.Require(ctx, tx, designer, center, "exams.design")
	if err != nil {
		tx.Rollback()
		t.Fatal(err)
	}
	selected, err := selectedQuestions(ctx, tx, center, Content{Questions: []Selection{{ID: typedQuestion.ID, Version: 1}}}, actor.ID)
	tx.Rollback()
	if err != nil || len(selected) != 1 || selected[0].Choices[1] != "درست" {
		t.Fatal("typed single-choice not compatible", selected, err)
	}
	typed.RequestID = uuid()
	typed.Content.Kind = "multiple_choice"
	typed.StructuredKey = json.RawMessage(`{"correct":["no","yes"]}`)
	unsupported, err := bank.Save(ctx, designer, center, "", typed)
	if err != nil {
		t.Fatal(err)
	}
	invalidExam := command
	invalidExam.RequestID = uuid()
	invalidExam.Content.Questions = []Selection{{ID: unsupported.ID, Version: 1}}
	if multi, err := s.Save(ctx, designer, center, "", invalidExam); err != nil || len(multi.Questions) != 1 || multi.Questions[0].Kind != "multiple_choice" {
		t.Fatal("structured format not accepted", err)
	}
	var results [2]Preview
	var errs [2]error
	var wg sync.WaitGroup
	for i := range results {
		wg.Add(1)
		go func(i int) { defer wg.Done(); results[i], errs[i] = s.Save(ctx, designer, center, "", command) }(i)
	}
	wg.Wait()
	for _, err := range errs {
		if err != nil {
			t.Fatal(err)
		}
	}
	draft := results[0]
	if draft.ID != results[1].ID || draft.Points100 != 125 || draft.Images != 1 || draft.Audience != 1 {
		t.Fatalf("bad preview %+v", draft)
	}
	if _, e = s.Publish(ctx, designer, center, draft.ID, draft.Revision); !errors.Is(e, access.Denied) {
		t.Fatal(e)
	}
	if _, e = s.Read(ctx, student, center, draft.ID); !errors.Is(e, access.Denied) {
		t.Fatal(e)
	}
	if _, e = s.Read(ctx, publisher, "school", draft.ID); !errors.Is(e, access.Denied) {
		t.Fatal(e)
	}
	unpublished, e := s.List(ctx, student, center, "", 1)
	if e != nil || len(unpublished.Items) != 0 {
		t.Fatal(e)
	}
	for i := range results {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			results[i], errs[i] = s.Publish(ctx, publisher, center, draft.ID, draft.Revision)
		}(i)
	}
	wg.Wait()
	for _, err := range errs {
		if err != nil {
			t.Fatal(err)
		}
	}
	published := results[0]
	if published.PublishedAt == "" || published.Revision != results[1].Revision {
		t.Fatal("duplicate publication")
	}
	referenceCommand.RequestID = uuid()
	referenceCommand.ExpectedVersion = 1
	referenceCommand.Value.Text = "مرجع نسخه دوم"
	if _, err := bank.SaveReference(ctx, designer, center, reference.ID, referenceCommand); err != nil {
		t.Fatal(err)
	}
	frozen, err := s.Read(ctx, publisher, center, published.ID)
	if err != nil || frozen.Questions[0].Reference == nil || frozen.Questions[0].Reference.Text != "مرجع نسخه اول" {
		t.Fatal("shared reference changed published exam", frozen, err)
	}
	if _, _, e = s.Image(ctx, publisher, center, published.ID, imageID); e != nil {
		t.Fatal(e)
	}
	if _, _, e = s.Image(ctx, student, center, published.ID, imageID); !errors.Is(e, access.Denied) {
		t.Fatal(e)
	}
	qcommand.ExpectedVersion = 1
	qcommand.RequestID = uuid()
	qcommand.Content.Prompt = "صورت جدید"
	qcommand.Key = 0
	if _, e = bank.Save(ctx, designer, center, question.ID, qcommand); e != nil {
		t.Fatal(e)
	}
	after, e := s.Read(ctx, publisher, center, published.ID)
	if e != nil || after.Questions[0].Prompt != "صورت اصلی" {
		t.Fatal("snapshot changed", e)
	}
	raw, _ := json.Marshal(after)
	if strings.Contains(string(raw), "\"key\"") || strings.Contains(string(raw), "answer_key") {
		t.Fatal("key leak")
	}
	var key, count int
	if e = db.QueryRow("SELECT min(answer_key),count(*) FROM exam_questions WHERE center=$1 AND exam_id=$2", center, published.ID).Scan(&key, &count); e != nil || key != 1 || count != 1 {
		t.Fatal("bad snapshot", e)
	}
	command.RequestID = uuid()
	command.ExpectedRevision = published.Revision
	if _, e = s.Save(ctx, designer, center, published.ID, command); !errors.Is(e, Conflict) {
		t.Fatal(e)
	}
	list, e := s.List(ctx, student, center, "", 1)
	if e != nil || list.Total < 1 {
		t.Fatal("not visible", e)
	}

	// A legacy bank version cannot enter a new draft, while an existing draft is
	// still readable and explains why publication is blocked.
	legacyID := uuid()
	exec("INSERT INTO questions(center,id,author_id) SELECT $1,$2,id FROM accounts WHERE username='exam-author-test'", center, legacyID)
	exec(`INSERT INTO question_versions(center,question_id,version,content,answer_key,actor_id,request_id,fingerprint)
 SELECT center,$2,1,content-'reference',answer_key,actor_id,$3,$4 FROM question_versions WHERE center=$1 AND question_id=$5 AND version=1`, center, legacyID, uuid(), []byte("legacy exam fixture"), question.ID)
	legacyCommand := command
	legacyCommand.RequestID = uuid()
	legacyCommand.ExpectedRevision = 0
	legacyCommand.Content.Questions = []Selection{{ID: legacyID, Version: 1}}
	if _, e = s.Save(ctx, designer, center, "", legacyCommand); !errors.Is(e, Unmapped) {
		t.Fatal("legacy question accepted into new draft", e)
	}
	historicalDraft := uuid()
	legacyContent, _ := json.Marshal(legacyCommand.Content)
	exec("INSERT INTO exams(center,id,author_id,content) SELECT $1,$2,id,$3 FROM accounts WHERE username='exam-author-test'", center, historicalDraft, string(legacyContent))
	oldDraft, e := s.Read(ctx, publisher, center, historicalDraft)
	if e != nil || oldDraft.CanPublish || !oldDraft.Questions[0].NeedsMapping {
		t.Fatal("legacy draft warning missing", e)
	}
	if _, e = s.Publish(ctx, publisher, center, historicalDraft, 1); !errors.Is(e, Unmapped) {
		t.Fatal("legacy question published", e)
	}
	exec("INSERT INTO individual_features SELECT $1,id,'exam.participate',false FROM accounts WHERE username='exam-student-test' ON CONFLICT(center,account_id,feature) DO UPDATE SET allowed=false", center)
	list, e = s.List(ctx, student, center, "", 1)
	if e != nil || list.Total != 0 {
		t.Fatal("individual deny ignored", e)
	}
	exec("DELETE FROM individual_features WHERE center=$1", center)
	testCompleteBuilder(t, db, s, bank, designer, publisher, student, center, courseID, group)
}
func TestRejectDuplicateQuestions(t *testing.T) {
	if valid(Command{RequestID: "72ae0123-8755-43ef-b2cc-ab185b1c105a", Content: Content{Title: "x", Minutes: 30, Groups: []string{}, Users: []string{"x"}, Questions: []Selection{{ID: "72ae0123-8755-43ef-b2cc-ab185b1c105a", Version: 1}, {ID: "72ae0123-8755-43ef-b2cc-ab185b1c105a", Version: 2}}}}) {
		t.Fatal("duplicate question")
	}
}
