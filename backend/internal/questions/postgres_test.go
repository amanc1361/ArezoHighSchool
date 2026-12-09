package questions

import (
	"arezo/internal/access"
	"arezo/migrations"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"errors"
	_ "github.com/lib/pq"
	"os"
	"sync"
	"testing"
	"time"
)

func TestVersionedAuthoring(t *testing.T) {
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
		if _, e = db.Exec(q, args...); e != nil {
			t.Fatal(e)
		}
	}

	exec("INSERT INTO accounts(username,display_name,password_hash) VALUES('question-author-test','مؤلف آزمون','unused'),('question-viewer-test','مشاهده‌کننده آزمون','unused') ON CONFLICT DO NOTHING")
	exec(`INSERT INTO memberships(account_id,center,role,grants) SELECT a.id,v.center,v.role,v.grants FROM (VALUES
 ('question-author-test','school','teacher',ARRAY['questions.design','questions.keys']),
 ('question-author-test','academy','student',ARRAY[]::text[]),
 ('question-viewer-test','school','student',ARRAY['questions.view'])
 ) v(username,center,role,grants) JOIN accounts a USING(username) ON CONFLICT(account_id,center) DO UPDATE SET active=true,grants=EXCLUDED.grants`)
	session := func(user, center string) []byte {
		token := user + center + "questions-test"
		hash := sha256.Sum256([]byte(token))
		exec("INSERT INTO sessions(token_hash,account_id,center,expires_at) SELECT $1,id,$2,$3 FROM accounts WHERE username=$4 ON CONFLICT(token_hash) DO UPDATE SET expires_at=EXCLUDED.expires_at", hash[:], center, time.Now().Add(time.Hour), user)
		return hash[:]
	}
	authorHash := session("question-author-test", "school")
	viewerHash := session("question-viewer-test", "school")
	academyHash := session("question-author-test", "academy")
	store := Postgres{DB: db}
	s := Service{Repository: store}
	image, _ := base64.StdEncoding.DecodeString("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jX1kAAAAASUVORK5CYII=")
	id, e := store.Upload(ctx, authorHash, "school", image)
	if e != nil {
		t.Fatal(e)
	}
	if _, _, e = store.Load(ctx, academyHash, "school", id); !errors.Is(e, access.Denied) {
		t.Fatalf("cross-center image %v", e)
	}
	var requestID string
	if e = db.QueryRow("SELECT gen_random_uuid()::text").Scan(&requestID); e != nil {
		t.Fatal(e)
	}
	var courseID, topicID string
	if e = db.QueryRow("INSERT INTO education_catalog(center,kind,code,title) VALUES('school','course',gen_random_uuid()::text,'مبانی هنر') RETURNING id").Scan(&courseID); e != nil {
		t.Fatal(e)
	}
	if e = db.QueryRow("INSERT INTO education_catalog(center,kind,code,title,parent_id,parent_kind) VALUES('school','topic',gen_random_uuid()::text,'رنگ',$1,'course') RETURNING id", courseID).Scan(&topicID); e != nil {
		t.Fatal(e)
	}
	command := Command{RequestID: requestID, Content: Content{CourseID: courseID, TopicID: topicID, Prompt: "کدام ویژگی اثر دیده می‌شود؟", Choices: []string{"تضاد", "تعادل"}, ImageID: id, Alt: "یک نقطه", Subject: "مبانی هنر", Topic: "رنگ", Skill: "تحلیل تصویر", Difficulty: "medium", Points100: 150, FixedOptions: true}, Key: 1}
	var wg sync.WaitGroup
	results := make([]Version, 2)
	errs := make([]error, 2)
	for i := range results {
		wg.Add(1)
		go func(i int) { defer wg.Done(); results[i], errs[i] = s.Save(ctx, authorHash, "school", "", command) }(i)
	}
	wg.Wait()
	for _, err := range errs {
		if err != nil {
			t.Fatal(err)
		}
	}
	if results[0].ID != results[1].ID || results[0].Version != 1 {
		t.Fatal("duplicate creation")
	}
	original := results[0]
	if _, e = s.Save(ctx, viewerHash, "school", "", command); !errors.Is(e, access.Denied) {
		t.Fatal(e)
	}
	if _, e = s.Read(ctx, academyHash, "school", original.ID, 0); !errors.Is(e, access.Denied) {
		t.Fatal(e)
	}
	readOnly, e := s.Read(ctx, viewerHash, "school", original.ID, 0)
	if e != nil || readOnly.Key != nil || readOnly.CanEdit {
		t.Fatalf("key leak: %+v %v", readOnly, e)
	}
	if _, _, e = store.Load(ctx, viewerHash, "school", id); e != nil {
		t.Fatal(e)
	}
	command.ExpectedVersion = 1
	command.Content.Prompt = "صورت اصلاح‌شده"
	command.Key = 0
	db.QueryRow("SELECT gen_random_uuid()::text").Scan(&command.RequestID)
	updated, e := s.Save(ctx, authorHash, "school", original.ID, command)
	if e != nil || updated.Version != 2 {
		t.Fatal(e)
	}
	db.QueryRow("SELECT gen_random_uuid()::text").Scan(&command.RequestID)
	if _, e = s.Save(ctx, authorHash, "school", original.ID, command); !errors.Is(e, Conflict) {
		t.Fatal("stale edit", e)
	}
	old, e := s.Read(ctx, authorHash, "school", original.ID, 1)
	if e != nil || old.Content.Prompt != original.Content.Prompt || old.Key == nil || *old.Key != 1 {
		t.Fatalf("old version changed: %+v %v", old, e)
	}
	list, e := s.List(ctx, viewerHash, "school", Query{Search: "صورت اصلاح", Page: 1})
	if e != nil || list.Total < 1 {
		t.Fatal(e)
	}
	testStructuredFormats(t, db, s, authorHash, viewerHash, academyHash, courseID, original.ID)
	testSharedReferences(t, db, s, authorHash, viewerHash, academyHash, courseID, id)
	exec("UPDATE memberships SET grants='{}' WHERE center='school' AND account_id=(SELECT id FROM accounts WHERE username='question-author-test')")
	if _, _, e = store.Load(ctx, authorHash, "school", id); !errors.Is(e, access.Denied) {
		t.Fatal("revocation", e)
	}
}
func TestValidateQuestion(t *testing.T) {
	if valid(Command{}) {
		t.Fatal("empty accepted")
	}
}
