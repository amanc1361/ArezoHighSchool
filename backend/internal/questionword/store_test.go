package questionword

import (
	"arezo/internal/access"
	"arezo/internal/questions"
	"arezo/migrations"
	"context"
	"crypto/sha256"
	"database/sql"
	"errors"
	_ "github.com/lib/pq"
	"os"
	"reflect"
	"sync"
	"testing"
)

func TestAtomicWordImport(t *testing.T) {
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
	exec := func(q string, a ...any) {
		t.Helper()
		if _, e := db.Exec(q, a...); e != nil {
			t.Fatal(e)
		}
	}
	session := func(name string, grants []string) []byte {
		exec("INSERT INTO accounts(username,display_name,password_hash) VALUES($1,$1,'unused') ON CONFLICT DO NOTHING", name)
		for _, g := range grants {
			exec("INSERT INTO memberships(account_id,center,role,grants) SELECT id,'school','teacher',ARRAY[$2] FROM accounts WHERE username=$1 ON CONFLICT(account_id,center) DO UPDATE SET grants=memberships.grants||EXCLUDED.grants", name, g)
		}
		h := sha256.Sum256([]byte(name))
		exec("INSERT INTO sessions(token_hash,account_id,center,expires_at) SELECT $1,id,'school',now()+interval '1 hour' FROM accounts WHERE username=$2 ON CONFLICT(token_hash) DO UPDATE SET expires_at=EXCLUDED.expires_at", h[:], name)
		return h[:]
	}
	h := session("word-test-author", []string{"questions.design", "questions.view"})
	viewer := session("word-test-viewer", []string{"questions.view"})
	other := session("word-test-other", []string{"questions.design"})
	s := Store{DB: db}
	var course string
	if e = db.QueryRow("INSERT INTO education_catalog(center,kind,code,title) VALUES('school','course',gen_random_uuid()::text,'درس ورود Word') RETURNING id").Scan(&course); e != nil {
		t.Fatal(e)
	}
	counts := func() [3]int {
		t.Helper()
		var n [3]int
		for i, table := range []string{"questions", "question_references", "question_images"} {
			if e := db.QueryRow("SELECT count(*) FROM " + table + " WHERE center='school' AND " + []string{"author_id", "author_id", "owner_id"}[i] + "=(SELECT id FROM accounts WHERE username='word-test-author')").Scan(&n[i]); e != nil {
				t.Fatal(e)
			}
		}
		return n
	}
	data, _ := Template()
	before := counts()
	b, e := s.Stage(ctx, h, "school", "test.docx", data)
	if e != nil {
		t.Fatal(e)
	}
	if counts() != before {
		t.Fatal("stage mutated bank")
	}
	if _, e = s.Stage(ctx, viewer, "school", "test.docx", data); !errors.Is(e, access.Denied) {
		t.Fatal("viewer staged", e)
	}
	if _, e = s.Read(ctx, other, "school", b.ID); !errors.Is(e, Missing) {
		t.Fatal("foreign owner read", e)
	}
	if _, e = s.Confirm(ctx, h, "school", b.ID, b.Revision); !errors.Is(e, Invalid) {
		t.Fatal("confirmed unreviewed", e)
	}
	commands := []questions.Command{}
	for _, r := range b.Payload.Rows {
		c := r.Command
		c.Content.CourseID = course
		commands = append(commands, c)
	}
	good := commands[9]
	commands[9].Content.Prompt = ""
	b, e = s.Edit(ctx, h, "school", b.ID, Edit{b.Revision, commands, true})
	if e != nil {
		t.Fatal(e)
	}
	if _, e = s.Confirm(ctx, h, "school", b.ID, b.Revision); e == nil {
		t.Fatal("invalid batch committed")
	}
	if counts() != before {
		t.Fatal("partial bank mutation", counts(), before)
	}
	commands[9] = good
	b, e = s.Edit(ctx, h, "school", b.ID, Edit{b.Revision, commands, true})
	if e != nil {
		t.Fatal(e)
	}
	if _, e = s.Edit(ctx, h, "school", b.ID, Edit{b.Revision - 1, commands, true}); !errors.Is(e, Conflict) {
		t.Fatal("stale edit", e)
	}
	var wg sync.WaitGroup
	result := make([]Batch, 2)
	errs := make([]error, 2)
	for i := range result {
		wg.Add(1)
		go func(i int) { defer wg.Done(); result[i], errs[i] = s.Confirm(ctx, h, "school", b.ID, b.Revision) }(i)
	}
	wg.Wait()
	for _, e := range errs {
		if e != nil {
			t.Fatal(e)
		}
	}
	b = result[0]
	if len(b.QuestionIDs) != 10 || !reflect.DeepEqual(b.QuestionIDs, result[1].QuestionIDs) {
		t.Fatal("duplicate confirmation", result)
	}
	after := counts()
	if after[0] != before[0]+10 || after[1] != before[1]+1 || after[2] != before[2]+1 {
		t.Fatal("bank counts", after, before)
	}
	selection := []Selection{}
	for _, id := range b.QuestionIDs {
		selection = append(selection, Selection{id, 1})
	}
	if _, e = s.Export(ctx, viewer, "school", ExportRequest{"candidate", selection}); e != nil {
		t.Fatal("viewer candidate", e)
	}
	if _, e = s.Export(ctx, viewer, "school", ExportRequest{"key", selection}); !errors.Is(e, access.Denied) {
		t.Fatal("viewer private export", e)
	}
	for _, mode := range []string{"author", "guide", "key"} {
		if _, e = s.Export(ctx, h, "school", ExportRequest{mode, selection}); e != nil {
			t.Fatal(mode, e)
		}
	}
	exec("UPDATE question_word_batches SET expires_at=now()-interval '1 hour' WHERE id=$1", b.ID)
	if e = s.Cleanup(ctx); e != nil {
		t.Fatal(e)
	}
	again, e := s.Confirm(ctx, h, "school", b.ID, 0)
	if e != nil || !reflect.DeepEqual(b.QuestionIDs, again.QuestionIDs) {
		t.Fatal("expired retry", e)
	}
	cancelled, e := s.Stage(ctx, h, "school", "cancel.docx", data)
	if e != nil {
		t.Fatal(e)
	}
	if e = s.Cancel(ctx, h, "school", cancelled.ID, cancelled.Revision); e != nil {
		t.Fatal(e)
	}
	if _, e = s.Confirm(ctx, h, "school", cancelled.ID, cancelled.Revision); !errors.Is(e, Conflict) {
		t.Fatal("cancel confirm", e)
	}
}
