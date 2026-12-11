package marking

import (
	"arezo/internal/access"
	"arezo/internal/exams"
	"arezo/migrations"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"errors"
	"os"
	"strings"
	"sync"
	"testing"
	"time"
)

func TestSelectedResultPublishedPolicyIsolationAndConcurrentRead(t *testing.T) {
	url := os.Getenv("AREZO_TEST_DATABASE_URL")
	if url == "" {
		t.Skip("isolated PostgreSQL required")
	}
	db, e := sql.Open("postgres", url)
	if e != nil {
		t.Fatal(e)
	}
	defer db.Close()
	ctx := context.Background()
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
	raw := func(v any) string { b, _ := json.Marshal(v); return string(b) }
	c := "result-policy-" + uid()
	exec("INSERT INTO centers(slug,title,description,position) VALUES($1,'انتخاب نتیجه','',99)", c)
	defer db.Exec("UPDATE exams SET deleted_at=now() WHERE center=$1", c)
	account := func(role string) (int64, string, []byte) {
		name := uid()
		var id int64
		if e := db.QueryRow("INSERT INTO accounts(username,display_name,password_hash) VALUES($1,'PRIVATE NAME','unused') RETURNING id", name).Scan(&id); e != nil {
			t.Fatal(e)
		}
		exec("INSERT INTO memberships(account_id,center,role) VALUES($1,$2,$3)", id, c, role)
		hash := sha256.Sum256([]byte(name))
		exec("INSERT INTO sessions VALUES($1,$2,$3,now()+interval '1 hour')", hash[:], id, c)
		return id, name, hash[:]
	}
	author, _, staff := account("admin")
	student, username, token := account("student")
	_, otherName, other := account("student")
	qid := uid()
	question := normalizedQuestion(exams.Question{ID: qid, Version: 1, Prompt: "صورت", Points100: 200, Choices: []string{"الف", "ب"}})
	exec("INSERT INTO questions(center,id,author_id,current_version) VALUES($1,$2,$3,1)", c, qid, author)
	exec(`INSERT INTO question_versions(center,question_id,version,content,answer_key,structured_key,actor_id,request_id,fingerprint) VALUES($1,$2,1,$3,0,'{"correct":["legacy-0"]}',$4,gen_random_uuid(),'x')`, c, qid, raw(question), author)
	makeExam := func(policy string, mode ...string) string {
		id := uid()
		p := exams.Content{Title: "چند تلاش", OpensLocal: "2026-12-11T09:00", Users: []string{username, otherName}, Rules: &exams.Rules{Attempts: 10, ResultMode: "manual", ResultSelection: policy}}
		if len(mode) > 0 {
			loc, _ := time.LoadLocation("Asia/Tehran")
			p.Rules.ResultMode = mode[0]
			p.Rules.ResultLocal = time.Now().Add(2 * time.Hour).In(loc).Format("2006-01-02T15:04")
		}
		exec("INSERT INTO exams(center,id,author_id,content,scoring,published_at,opens_at,closes_at,timezone) VALUES($1,$2,$3,$4,'{}',now(),now()-interval '1 hour',now()+interval '1 hour','Asia/Tehran')", c, id, author, raw(p))
		exec(`INSERT INTO exam_questions(center,exam_id,position,question_id,question_version,content,answer_key,structured_key) VALUES($1,$2,0,$3,1,$4,0,'{"correct":["legacy-0"]}')`, c, id, qid, raw(question))
		return id
	}
	makeAttempt := func(exam string, n int, submitted bool) string {
		id := uid()
		if submitted {
			exec("INSERT INTO exam_attempts(center,id,exam_id,account_id,number,start_request,questions,due_at,submitted_at,receipt,reason,digest) VALUES($1,$2,$3,$4,$5,gen_random_uuid(),$6,now()+interval '1 hour',now()+$7*interval '1 second',gen_random_uuid(),'manual','fixture')", c, id, exam, student, n, raw([]exams.Question{question}), n)
		} else {
			exec("INSERT INTO exam_attempts(center,id,exam_id,account_id,number,start_request,questions,due_at) VALUES($1,$2,$3,$4,$5,gen_random_uuid(),$6,now()+interval '1 hour')", c, id, exam, student, n, raw([]exams.Question{question}))
		}
		return id
	}
	publish := func(attempt string, score int, version int, key int) {
		payload := map[string]any{"score100": score, "points100": 200, "pending": 0, "keyVersion": key, "rows": []any{map[string]any{"questionId": qid, "score100": score, "points100": 200}}}
		exec("INSERT INTO marking_releases(center,sheet_id,version,revision,payload) SELECT center,id,$3,$3,$4 FROM marking_sheets WHERE center=$1 AND attempt_id=$2", c, attempt, version, raw(payload))
	}
	store := Store{DB: db}
	best := makeExam("best")
	latest := makeExam("latest")
	legacy := makeExam("")
	for _, id := range []string{best, latest, legacy} {
		v, e := store.SelectedResult(ctx, token, c, id)
		if e != nil || v.Status != "no_submissions" || v.Selected != nil {
			t.Fatalf("empty %+v %v", v, e)
		}
	}
	first := map[string]string{}
	last := map[string]string{}
	for _, exam := range []string{best, latest, legacy} {
		first[exam] = makeAttempt(exam, 1, true)
		publish(first[exam], 200, 1, 0)
		last[exam] = makeAttempt(exam, 2, true)
		publish(last[exam], 100, 1, 0)
	}
	v, e := store.SelectedResult(ctx, token, c, best)
	if e != nil || v.Selected == nil || v.Selected.ID != first[best] || v.Provisional || v.Published != 2 {
		t.Fatalf("best %+v %v", v, e)
	}
	for _, id := range []string{latest, legacy} {
		v, e = store.SelectedResult(ctx, token, c, id)
		if e != nil || v.Policy != "latest" || v.Selected == nil || v.Selected.ID != last[id] {
			t.Fatalf("latest %+v %v", v, e)
		}
	}
	pbest, platest := makeAttempt(best, 3, true), makeAttempt(latest, 3, true)
	makeAttempt(best, 4, false)
	v, e = store.SelectedResult(ctx, token, c, best)
	if e != nil || !v.Provisional || v.Pending != 1 || v.Submitted != 3 || v.Selected == nil || v.Selected.ID != first[best] {
		t.Fatalf("provisional best %+v %v", v, e)
	}
	v, e = store.SelectedResult(ctx, token, c, latest)
	if e != nil || v.Selected != nil || v.Status != "awaiting_publication" || v.Published != 2 {
		t.Fatalf("latest pending %+v %v", v, e)
	}
	publish(pbest, 200, 1, 0)
	publish(platest, -20, 1, 0)
	v, e = store.SelectedResult(ctx, token, c, best)
	if e != nil || v.Provisional || v.Selected == nil || v.Selected.ID != pbest {
		t.Fatalf("tie %+v %v", v, e)
	}
	v, e = store.SelectedResult(ctx, token, c, latest)
	if e != nil || v.Selected == nil || *v.Selected.Score100 != -20 {
		t.Fatalf("negative latest %+v %v", v, e)
	}
	before := func() string {
		var s string
		if e := db.QueryRow("SELECT md5(string_agg(row_to_json(r)::text,'' ORDER BY sheet_id,version)) FROM marking_releases r WHERE center=$1", c).Scan(&s); e != nil {
			t.Fatal(e)
		}
		return s
	}()
	future := makeExam("latest", "scheduled")
	makeAttempt(future, 1, true)
	if v, e := store.SelectedResult(ctx, token, c, future); e != nil || v.Published != 0 || v.Selected != nil || v.Pending != 1 || v.Attempts[0].Score100 != nil {
		t.Fatalf("scheduled result leaked before publication %+v %v", v, e)
	}
	// A newly initialized sheet is exercised by simultaneous first result reads.
	concurrent := makeExam("best")
	attempt := makeAttempt(concurrent, 1, true)
	publish(attempt, 0, 1, 0)
	var wg sync.WaitGroup
	errs := make(chan error, 2)
	for i := 0; i < 2; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			x, e := store.SelectedResult(ctx, token, c, concurrent)
			if e == nil && (x.Selected == nil || *x.Selected.Score100 != 0) {
				e = Invalid
			}
			errs <- e
		}()
	}
	wg.Wait()
	close(errs)
	for e := range errs {
		if e != nil {
			t.Fatal("concurrent initialization", e)
		}
	}
	// Explicit new-key evidence prevents mixing old publications across attempts.
	batch := uid()
	exec(`INSERT INTO marking_regrade_batches(center,id,exam_id,actor_id,request_id,base_version,fingerprint,roster_hash,reason,changes,preview,expires_at) VALUES($1,$2,$3,$4,gen_random_uuid(),0,'x','x','fixture','[]','{}',now()+interval '1 hour')`, c, batch, best, author)
	exec("INSERT INTO marking_key_versions(center,exam_id,version,batch_id,overrides) VALUES($1,$2,1,$3,'{}')", c, best, batch)
	v, e = store.SelectedResult(ctx, token, c, best)
	if e != nil || v.KeyVersion != 1 || v.Published != 0 || v.Selected != nil {
		t.Fatalf("mixed old keys %+v %v", v, e)
	}
	publish(last[best], 50, 2, 1)
	v, e = store.SelectedResult(ctx, token, c, best)
	if e != nil || v.Selected == nil || v.Selected.ID != last[best] || !v.Provisional || v.Published != 1 {
		t.Fatalf("same-key selected %+v %v", v, e)
	}
	payload := raw(v)
	for _, secret := range []string{"PRIVATE NAME", "structuredKey", "answers", "feedback", "actorId"} {
		if strings.Contains(payload, secret) {
			t.Fatal("private data leaked", secret)
		}
	}
	own, e := store.SelectedResult(ctx, other, c, best)
	if e != nil || own.Submitted != 0 || own.Selected != nil {
		t.Fatalf("other candidate %+v %v", own, e)
	}
	if _, e = store.SelectedResult(ctx, staff, c, best); !errors.Is(e, access.Denied) {
		t.Fatal("staff accessed candidate summary", e)
	}
	// Before the extra zero/current-key publications, every original release is
	// retained; immutable release count provides independent preservation evidence.
	var original int
	if e = db.QueryRow("SELECT count(*) FROM marking_releases WHERE center=$1 AND version=1", c).Scan(&original); e != nil || original != 9 {
		t.Fatal("release history", original, e, before)
	}
	var preserved string
	if e = db.QueryRow("SELECT md5(string_agg(row_to_json(r)::text,'' ORDER BY r.sheet_id,r.version)) FROM marking_releases r JOIN marking_sheets s ON s.center=r.center AND s.id=r.sheet_id WHERE r.center=$1 AND s.attempt_id<>$2 AND r.version=1", c, attempt).Scan(&preserved); e != nil || preserved != before {
		t.Fatal("published results changed", e)
	}
	exec("UPDATE memberships SET active=false WHERE center=$1 AND account_id=$2", c, student)
	if _, e = store.SelectedResult(ctx, token, c, best); !errors.Is(e, access.Denied) {
		t.Fatal("revoked membership", e)
	}
}
