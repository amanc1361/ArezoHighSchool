package attempts

import (
	"arezo/internal/access"
	"arezo/internal/exams"
	"arezo/internal/questions/questiontype"
	"arezo/migrations"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	_ "github.com/lib/pq"
	"os"
	"strings"
	"sync"
	"testing"
	"time"
)

func TestPersistentCandidateFlow(t *testing.T) {
	url := os.Getenv("AREZO_TEST_DATABASE_URL")
	if url == "" {
		t.Skip("requires isolated PostgreSQL")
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
		if _, e := db.Exec(q, args...); e != nil {
			t.Fatal(e)
		}
	}
	uid := func() string {
		t.Helper()
		var id string
		if e := db.QueryRow("SELECT gen_random_uuid()::text").Scan(&id); e != nil {
			t.Fatal(e)
		}
		return id
	}
	c := "attempt-" + uid()
	exec("INSERT INTO centers(slug,title,description,position) VALUES($1,'پذیرش پاسخ‌برگ','',99)", c)
	users := []string{"candidate-" + uid(), "other-" + uid(), "staff-" + uid()}
	hashes := [][]byte{}
	var account int64
	for i, user := range users {
		var aid int64
		if e = db.QueryRow("INSERT INTO accounts(username,display_name,password_hash) VALUES($1,$1,'unused') RETURNING id", user).Scan(&aid); e != nil {
			t.Fatal(e)
		}
		role := "student"
		if i == 2 {
			role = "teacher"
		}
		exec("INSERT INTO memberships(account_id,center,role) VALUES($1,$2,$3)", aid, c, role)
		h := sha256.Sum256([]byte(user))
		hashes = append(hashes, h[:])
		exec("INSERT INTO sessions VALUES($1,$2,$3,now()+interval '1 hour')", h[:], aid, c)
		if i == 0 {
			account = aid
		}
	}
	s := Store{DB: db}
	loc, _ := time.LoadLocation("Asia/Tehran")
	now := time.Now()
	p := exams.Content{Title: "آزمون ده قالب", Instructions: "پاسخ دهید", OpensLocal: now.Add(-time.Hour).In(loc).Format("2006-01-02T15:04"), ClosesLocal: now.Add(time.Hour).In(loc).Format("2006-01-02T15:04"), Minutes: 30, Groups: []string{}, Users: users[:2], Questions: []exams.Selection{}, Rules: &exams.Rules{Attempts: 2, Backtracking: false, ResultMode: "manual", ShuffleOptions: true}}
	p.Rules.Exceptions = []exams.Exception{{Username: users[1], OpensLocal: p.OpensLocal, ClosesLocal: now.Add(2 * time.Hour).In(loc).Format("2006-01-02T15:04"), Minutes: 60, Attempts: 1}}
	var fixtures []struct {
		Kind questiontype.Kind `json:"kind"`
		Body json.RawMessage   `json:"body"`
		Key  json.RawMessage   `json:"key"`
	}
	raw, e := os.ReadFile("../questions/testdata/formats.json")
	if e != nil {
		t.Fatal(e)
	}
	if e = json.Unmarshal(raw, &fixtures); e != nil {
		t.Fatal(e)
	}
	for i := range fixtures {
		if fixtures[i].Kind == questiontype.Essay {
			fixtures[i].Body = json.RawMessage(`{"maxCharacters":100000,"maxFiles":0}`)
		}
	}
	qids := []string{}
	for range fixtures {
		qids = append(qids, uid())
	}
	legacyID := uid()
	for _, id := range append(qids, legacyID) {
		p.Questions = append(p.Questions, exams.Selection{ID: id, Version: 1})
	}
	raw, _ = json.Marshal(p)
	examID := uid()
	exec("INSERT INTO exams(center,id,author_id,content,published_at,opens_at,closes_at,timezone) VALUES($1,$2,$3,$4,now(),$5,$6,'Asia/Tehran')", c, examID, account, string(raw), now.Add(-time.Hour), now.Add(time.Hour))
	for i, f := range fixtures {
		content, _ := json.Marshal(map[string]any{"kind": f.Kind, "formatVersion": 1, "prompt": fmt.Sprint("قالب ", f.Kind), "body": f.Body, "choices": []string{}, "points100": 100, "imageId": "", "alt": ""})
		exec("INSERT INTO questions(center,id,author_id,current_version) VALUES($1,$2,$3,1)", c, qids[i], account)
		exec("INSERT INTO question_versions(center,question_id,version,content,structured_key,actor_id,request_id,fingerprint,answer_key) VALUES($1,$2,1,$3,$4,$5,gen_random_uuid(),'x',CASE WHEN $3::jsonb->>'kind'='single_choice' THEN 1 ELSE NULL END)", c, qids[i], string(content), string(f.Key), account)
		exec("INSERT INTO exam_questions(center,exam_id,position,question_id,question_version,content,structured_key) VALUES($1,$2,$3,$4,1,$5,$6)", c, examID, i, qids[i], string(content), string(f.Key))
	}
	old := `{"prompt":"قدیمی","choices":["اول","دوم","سوم"],"points100":100,"fixedOptions":false}`
	exec("INSERT INTO questions(center,id,author_id,current_version) VALUES($1,$2,$3,1)", c, legacyID, account)
	exec("INSERT INTO question_versions(center,question_id,version,content,answer_key,actor_id,request_id,fingerprint) VALUES($1,$2,1,$3,1,$4,gen_random_uuid(),'x')", c, legacyID, old, account)
	exec("INSERT INTO exam_questions(center,exam_id,position,question_id,question_version,content,answer_key) VALUES($1,$2,10,$3,1,$4,1)", c, examID, legacyID, old)
	originalGroup, otherGroup := uid(), uid()
	exec("INSERT INTO center_policies(center) VALUES($1)", c)
	exec("INSERT INTO candidate_groups(center,id,title) VALUES($1,$2,'گروه اولیه'),($1,$3,'گروه همراه')", c, originalGroup, otherGroup)
	exec("INSERT INTO candidate_group_members VALUES($1,$2,$4),($1,$3,$4)", c, originalGroup, otherGroup, account)
	lobby, e := s.Lobby(ctx, hashes[0], c, examID)
	if e != nil || !lobby.CanStart {
		t.Fatal(lobby, e)
	}
	var first [2]View
	var errs [2]error
	var wg sync.WaitGroup
	request := uid()
	for i := range first {
		wg.Add(1)
		go func(i int) { defer wg.Done(); first[i], errs[i] = s.Start(ctx, hashes[0], c, examID, request) }(i)
	}
	wg.Wait()
	if errs[0] != nil || errs[1] != nil || first[0].ID != first[1].ID {
		t.Fatal("concurrent start", errs)
	}
	v := first[0]
	var frozen string
	if err := db.QueryRow("SELECT groups::text FROM exam_attempt_group_snapshots WHERE center=$1 AND attempt_id=$2", c, v.ID).Scan(&frozen); err != nil || !strings.Contains(frozen, "گروه اولیه") || !strings.Contains(frozen, "گروه همراه") {
		t.Fatal("start group evidence", frozen, err)
	}
	exec("UPDATE candidate_groups SET title='گروه ویرایش‌شده' WHERE center=$1 AND id=$2", c, originalGroup)
	exec("DELETE FROM candidate_group_members WHERE center=$1 AND group_id=$2 AND account_id=$3", c, otherGroup, account)
	if _, err := s.Start(ctx, hashes[0], c, examID, request); err != nil {
		t.Fatal(err)
	}
	var retried string
	if err := db.QueryRow("SELECT groups::text FROM exam_attempt_group_snapshots WHERE center=$1 AND attempt_id=$2", c, v.ID).Scan(&retried); err != nil || retried != frozen {
		t.Fatal("retry rewrote historical groups", err)
	}
	if _, err := db.Exec("DELETE FROM exam_attempt_group_snapshots WHERE center=$1 AND attempt_id=$2", c, v.ID); err == nil {
		t.Fatal("group evidence deleted")
	}

	if _, e = s.Read(ctx, hashes[1], c, v.ID); !errors.Is(e, Missing) {
		t.Fatal("other owner", e)
	}
	if _, e = s.Read(ctx, hashes[0], "academy", v.ID); !errors.Is(e, access.Denied) {
		t.Fatal("other center", e)
	}
	if _, e = s.Start(ctx, hashes[2], c, examID, uid()); !errors.Is(e, access.Denied) {
		t.Fatal("staff attempt", e)
	}
	bytes, _ := json.Marshal(v)
	for _, secret := range []string{"PRIVATE", "structuredKey", "correct", "answer_key", "criteria", "users", "گروه اولیه", "گروه همراه"} {
		if strings.Contains(string(bytes), secret) {
			t.Fatal("private data", secret)
		}
	}
	presentations := func(attempt string, want int) {
		t.Helper()
		var got int
		if err := db.QueryRow("SELECT count(*) FROM exam_question_presentations WHERE center=$1 AND attempt_id=$2", c, attempt).Scan(&got); err != nil || got != want {
			t.Fatalf("presentations: got %d want %d: %v", got, want, err)
		}
	}
	presentations(v.ID, 1)
	if _, err := s.Read(ctx, hashes[0], c, v.ID); err != nil {
		t.Fatal(err)
	}
	presentations(v.ID, 1)
	answers := []string{`{"selected":["b"]}`, `{"selected":["a","b"]}`, `{"values":{"p":false}}`, `{"values":{"a":true,"b":false}}`, `{"values":{"a":"پاسخ","b":"۱۲"}}`, `{"values":{"p":"جواب"}}`, `{"text":"پاسخ تشریحی","fileIds":[]}`, `{"text":"فایل","fileIds":[]}`, `{"text":"اثر","fileIds":[]}`, `{"pairs":{"a":"y","b":"x"}}`, `{"selected":["legacy-1"]}`}
	// The byte envelope must accommodate the format's Unicode character limit.
	large, _ := json.Marshal(questiontype.WrittenAnswer{Text: strings.Repeat("🎨", 60000), FileIDs: []string{}})
	answers[6] = string(large)
	firstFileID := ""
	for i, answer := range answers {
		if i == 7 || i == 8 {
			f, e := s.Upload(ctx, hashes[0], c, v.ID, v.Questions[i].ID, uid(), "answer.pdf", []byte("%PDF-1.4\nprivate candidate file"))
			if e != nil {
				t.Fatal("upload", e)
			}
			if firstFileID == "" {
				firstFileID = f.ID
			}
			answer = fmt.Sprintf(`{"text":"اثر","fileIds":[%q]}`, f.ID)
			if _, _, e = s.Download(ctx, hashes[1], c, v.ID, f.ID); !errors.Is(e, Missing) {
				t.Fatal("foreign download", e)
			}
			if _, _, e = s.Download(ctx, hashes[0], c, v.ID, f.ID); e != nil {
				t.Fatal(e)
			}
		}
		cmd := Command{RequestID: uid(), ExpectedRevision: v.Revision, QuestionID: v.Questions[i].ID, Answer: json.RawMessage(answer)}
		if i < len(answers)-1 {
			next := i + 1
			cmd.NextPosition = &next
		}
		saved, e := s.Save(ctx, hashes[0], c, v.ID, cmd)
		if e != nil {
			t.Fatalf("save type %d: %v", i, e)
		}
		want := i + 2
		if want > len(v.Questions) {
			want = len(v.Questions)
		}
		presentations(v.ID, want)
		repeat, e := s.Save(ctx, hashes[0], c, v.ID, cmd)
		if e != nil || saved.Revision != repeat.Revision {
			t.Fatal("lost acknowledgement retry", e)
		}
		if i == 0 {
			bad := cmd
			bad.RequestID = uid()
			if _, e = s.Save(ctx, hashes[0], c, v.ID, bad); !errors.Is(e, Conflict) {
				t.Fatal("two tabs", e)
			}
			cmd.Answer = json.RawMessage(`{"selected":["a"]}`)
			if _, e = s.Save(ctx, hashes[0], c, v.ID, cmd); !errors.Is(e, Conflict) {
				t.Fatal("request reuse", e)
			}
		}
		v, e = s.Read(ctx, hashes[0], c, v.ID)
		if e != nil || string(v.Answers[saved.Questions[i].ID]) == "" {
			t.Fatal("reconnect", e)
		}
	}
	// Individual limits are applied at start, and another attempt's file cannot be attached.
	presentations(v.ID, len(v.Questions))
	other, err := s.Start(ctx, hashes[1], c, examID, uid())
	if err != nil || other.DueAt.Sub(other.StartedAt) != time.Hour {
		t.Fatal("individual duration", other.DueAt, err)
	}
	var noGroups string
	if err := db.QueryRow("SELECT groups::text FROM exam_attempt_group_snapshots WHERE center=$1 AND attempt_id=$2", c, other.ID).Scan(&noGroups); err != nil || noGroups != "[]" {
		t.Fatal("known empty group snapshot", noGroups, err)
	}
	next := 7
	other, err = s.Save(ctx, hashes[1], c, other.ID, Command{RequestID: uid(), ExpectedRevision: other.Revision, QuestionID: other.Questions[0].ID, Answer: json.RawMessage("null"), NextPosition: &next})
	if err != nil {
		t.Fatal(err)
	}
	f, err := s.Upload(ctx, hashes[1], c, other.ID, other.Questions[7].ID, uid(), "foreign.pdf", []byte("%PDF-1.4 foreign"))
	if err != nil {
		t.Fatal(err)
	}
	// A well-formed file answer must still reject another owner's file ID.
	presentations(other.ID, 2) // Jumping over six questions does not present them.
	if _, err = s.Save(ctx, hashes[1], c, other.ID, Command{RequestID: uid(), ExpectedRevision: other.Revision, QuestionID: other.Questions[7].ID, Answer: json.RawMessage(fmt.Sprintf(`{"text":"foreign","fileIds":[%q]}`, firstFileID))}); !errors.Is(err, Invalid) {
		t.Fatal("foreign attachment accepted", f.ID, err)
	}
	exec("UPDATE exam_attempts SET due_at=clock_timestamp()-interval '1 second' WHERE center=$1 AND id=$2", c, other.ID)
	late := Command{RequestID: uid(), ExpectedRevision: other.Revision, QuestionID: other.Questions[7].ID, Answer: json.RawMessage(`{"text":"too late","fileIds":[]}`)}
	if _, err = s.Save(ctx, hashes[1], c, other.ID, late); !errors.Is(err, Closed) {
		t.Fatal("late answer accepted", err)
	}
	timed, err := s.Read(ctx, hashes[1], c, other.ID)
	if err != nil || timed.Receipt == nil || timed.Receipt.Reason != "timeout" || len(timed.Answers) != 0 {
		t.Fatal("read expiry without worker", timed, err)
	}
	bad := Command{RequestID: uid(), ExpectedRevision: v.Revision, QuestionID: v.Questions[v.Position].ID, Answer: json.RawMessage(answers[10])}
	zero := 0
	bad.NextPosition = &zero
	if _, e = s.Save(ctx, hashes[0], c, v.ID, bad); !errors.Is(e, Invalid) {
		t.Fatal("backtracking", e)
	}
	// Invalid answer fields must neither reveal grading nor mutate the saved sheet.
	invalid := Command{RequestID: uid(), ExpectedRevision: v.Revision, QuestionID: v.Questions[v.Position].ID, Answer: json.RawMessage(`{"selected":["foreign-option"]}`)}
	if _, err := s.Save(ctx, hashes[0], c, v.ID, invalid); !errors.Is(err, Invalid) {
		t.Fatal("invalid option", err)
	}
	unchanged, err := s.Read(ctx, hashes[0], c, v.ID)
	if err != nil || unchanged.Revision != v.Revision {
		t.Fatal("invalid command changed revision", err)
	}
	var submitted [2]View
	for i := range submitted {
		wg.Add(1)
		go func(i int) { defer wg.Done(); submitted[i], errs[i] = s.Submit(ctx, hashes[0], c, v.ID, v.Revision) }(i)
	}
	wg.Wait()
	if errs[0] != nil || errs[1] != nil || submitted[0].Receipt == nil || submitted[0].Receipt.ID != submitted[1].Receipt.ID {
		t.Fatal("one receipt", errs)
	}
	invalid.RequestID = uid()
	invalid.ExpectedRevision = submitted[0].Revision
	if _, err := s.Save(ctx, hashes[0], c, v.ID, invalid); !errors.Is(err, Closed) {
		t.Fatal("submitted sheet editable", err)
	}
	presentations(v.ID, len(v.Questions))
	if _, err := db.Exec("DELETE FROM exam_question_presentations WHERE center=$1 AND attempt_id=$2", c, v.ID); err == nil {
		t.Fatal("presentation history deleted")
	}
	var events int
	if err := db.QueryRow("SELECT count(*) FROM exam_attempt_events WHERE center=$1 AND attempt_id=$2 AND action='manual'", c, v.ID).Scan(&events); err != nil || events != 1 {
		t.Fatal("duplicate submit history", events, err)
	}
	if _, err := db.Exec("UPDATE exam_attempts SET answers='{}' WHERE center=$1 AND id=$2", c, v.ID); err == nil {
		t.Fatal("submitted answers changed")
	}
	if _, err := db.Exec("DELETE FROM exam_attempt_events WHERE center=$1 AND attempt_id=$2", c, v.ID); err == nil {
		t.Fatal("history deleted")
	}
	retry, e := s.Start(ctx, hashes[0], c, examID, request)
	if e != nil || retry.ID != v.ID {
		t.Fatal("start retried after submission", e)
	}
	second, e := s.Start(ctx, hashes[0], c, examID, uid())
	if e != nil || second.Number != 2 {
		t.Fatal("second attempt", e)
	}
	var nextGroups string
	if err := db.QueryRow("SELECT groups::text FROM exam_attempt_group_snapshots WHERE center=$1 AND attempt_id=$2", c, second.ID).Scan(&nextGroups); err != nil || !strings.Contains(nextGroups, "گروه ویرایش‌شده") || strings.Contains(nextGroups, "گروه همراه") {
		t.Fatal("new attempt gets new membership", nextGroups, err)
	}
	exec("UPDATE exam_attempts SET due_at=clock_timestamp()-interval '1 second' WHERE center=$1 AND id=$2", c, second.ID)
	if e = s.Expire(ctx); e != nil {
		t.Fatal(e)
	}
	expired, e := s.Read(ctx, hashes[0], c, second.ID)
	if e != nil || expired.Receipt == nil || expired.Receipt.Reason != "timeout" {
		t.Fatal("worker timeout", e)
	}
	if _, e = s.Start(ctx, hashes[0], c, examID, uid()); !errors.Is(e, Closed) {
		t.Fatal("attempt limit", e)
	}
	// Historical attempts without presentation records must stay unknown when
	// internal file operations or submission read them; neither serves a new question.
	historical := uid()
	historicalQuestions, _ := json.Marshal(v.Questions)
	exec("INSERT INTO exam_attempts(center,id,exam_id,account_id,number,start_request,position,questions,due_at) VALUES($1,$2,$3,$4,3,gen_random_uuid(),7,$5,now()+interval '10 minutes')", c, historical, examID, account, string(historicalQuestions))
	uploaded, err := s.Upload(ctx, hashes[0], c, historical, v.Questions[7].ID, uid(), "historical.pdf", []byte("%PDF-1.4\nprivate history"))
	if err != nil {
		t.Fatal("historical upload", err)
	}
	if _, _, err = s.Download(ctx, hashes[0], c, historical, uploaded.ID); err != nil {
		t.Fatal("historical download", err)
	}
	presentations(historical, 0)
	if _, err = s.Submit(ctx, hashes[0], c, historical, 1); err != nil {
		t.Fatal("historical submit", err)
	}
	if _, err = s.Read(ctx, hashes[0], c, historical); err != nil {
		t.Fatal("historical receipt", err)
	}
	presentations(historical, 0)
	var historicalGroups int
	if err := db.QueryRow("SELECT count(*) FROM exam_attempt_group_snapshots WHERE center=$1 AND attempt_id=$2", c, historical).Scan(&historicalGroups); err != nil || historicalGroups != 0 {
		t.Fatal("historical groups inferred", historicalGroups, err)
	}
	// The shared audience gate is rechecked on every request, including files and receipts.
	exec("INSERT INTO center_policies(center) VALUES($1) ON CONFLICT DO NOTHING", c)
	exec("INSERT INTO center_features(center,feature) VALUES($1,'exam.participate')", c)
	exec("UPDATE centers SET candidate_groups_enabled=true WHERE slug=$1", c)
	if _, err := s.Read(ctx, hashes[0], c, v.ID); !errors.Is(err, Missing) {
		t.Fatal("revoked participation", err)
	}
	exec("INSERT INTO individual_features(center,account_id,feature,allowed) VALUES($1,$2,'exam.participate',true)", c, account)
	if _, err := s.Read(ctx, hashes[0], c, v.ID); err != nil {
		t.Fatal("restored participation", err)
	}
	exec("UPDATE memberships SET active=false WHERE center=$1 AND account_id=$2", c, account)
	if _, e = s.Read(ctx, hashes[0], c, v.ID); !errors.Is(e, access.Denied) {
		t.Fatal("revoked membership", e)
	}
	exec("UPDATE memberships SET active=true WHERE center=$1 AND account_id=$2", c, account)
	exec("INSERT INTO sessions VALUES($1,$2,$3,now()+interval '1 hour') ON CONFLICT(token_hash) DO UPDATE SET expires_at=EXCLUDED.expires_at", hashes[0], account, c)
	exec("UPDATE exams SET deleted_at=now() WHERE center=$1 AND id=$2", c, examID)
	if _, e = s.Read(ctx, hashes[0], c, v.ID); !errors.Is(e, Missing) {
		t.Fatal("deleted exam", e)
	}
}
