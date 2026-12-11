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
	"testing"
)

func TestRankingPublishedCohortTiesVersionsAndPermissions(t *testing.T) {
	url := os.Getenv("AREZO_TEST_DATABASE_URL")
	if url == "" {
		t.Skip("requires isolated PostgreSQL")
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
	c := "ranking-" + uid()
	exec("INSERT INTO centers VALUES($1,'پذیرش رتبه','','Asia/Tehran',99)", c)
	defer db.Exec("UPDATE exams SET deleted_at=now() WHERE center=$1", c)
	account := func(role, grants string) (int64, []byte) {
		t.Helper()
		var id int64
		name := uid()
		if e := db.QueryRow("INSERT INTO accounts(username,display_name,password_hash) VALUES($1,'PRIVATE NAME','unused') RETURNING id", name).Scan(&id); e != nil {
			t.Fatal(e)
		}
		exec("INSERT INTO memberships(account_id,center,role,grants) VALUES($1,$2,$3,$4)", id, c, role, grants)
		h := sha256.Sum256([]byte(name))
		exec("INSERT INTO sessions VALUES($1,$2,$3,now()+interval '1 hour')", h[:], id, c)
		return id, h[:]
	}
	actor, token := account("teacher", "{questions.analyze}")
	_, student := account("student", "{}")
	_, denied := account("teacher", "{}")
	qid, exam := uid(), uid()
	q := normalizedQuestion(exams.Question{ID: qid, Version: 1, Prompt: "صورت", Points100: 200, Choices: []string{"الف", "ب"}})
	exec("INSERT INTO questions(center,id,author_id,current_version) VALUES($1,$2,$3,1)", c, qid, actor)
	exec(`INSERT INTO question_versions(center,question_id,version,content,answer_key,structured_key,actor_id,request_id,fingerprint) VALUES($1,$2,1,$3,0,'{"correct":["legacy-0"]}',$4,gen_random_uuid(),'x')`, c, qid, raw(q), actor)
	exec("INSERT INTO exams(center,id,author_id,content,scoring,published_at,opens_at,closes_at,timezone) VALUES($1,$2,$3,$4,'{}',now(),now()-interval '1 hour',now()+interval '1 hour','Asia/Tehran')", c, exam, actor, raw(exams.Content{Title: "رتبه‌های مشترک", Rules: &exams.Rules{ResultSelection: "best", ResultMode: "manual"}}))
	exec(`INSERT INTO exam_questions(center,exam_id,position,question_id,question_version,content,answer_key,structured_key) VALUES($1,$2,0,$3,1,$4,0,'{"correct":["legacy-0"]}')`, c, exam, qid, raw(q))
	attempt := func(learner int64, n, version int) string {
		id := uid()
		snapshot := q
		snapshot.Version = version
		exec("INSERT INTO exam_attempts(center,id,exam_id,account_id,number,start_request,questions,due_at,submitted_at,receipt,reason,digest) VALUES($1,$2,$3,$4,$5,gen_random_uuid(),$6,now()+interval '1 hour',now()+$7*interval '1 second',gen_random_uuid(),'manual','fixture')", c, id, exam, learner, n, raw([]exams.Question{snapshot}), n)
		return id
	}
	publish := func(id string, score, points, version, key int) {
		exec("INSERT INTO marking_releases(center,sheet_id,version,revision,payload) SELECT center,id,$3,$3,$4 FROM marking_sheets WHERE center=$1 AND attempt_id=$2", c, id, version, raw(map[string]any{"score100": score, "points100": points, "pending": 0, "keyVersion": key, "rows": []any{map[string]any{"questionId": qid, "points100": 200, "score100": score, "feedback": "PRIVATE FEEDBACK"}}}))
	}
	scores := []int{200, 200, 150, 100, 100, 50, 0, -20, -20, 220}
	var first int64
	ids := []string{}
	for i := 0; i < 13; i++ {
		learner, _ := account("student", "{}")
		if i == 0 {
			first = learner
		}
		version := 1
		if i == 12 {
			version = 2
		}
		id := attempt(learner, 1, version)
		ids = append(ids, id)
		if i < 10 {
			publish(id, scores[i], 200, 1, 0)
		} else if i == 11 {
			publish(id, 100, 199, 1, 0)
		} else if i == 12 {
			publish(id, 100, 200, 1, 0)
		}
	}
	// An active retry does not remove a submitted learner from the population.
	exec("INSERT INTO exam_attempts(center,exam_id,account_id,number,start_request,questions,due_at) VALUES($1,$2,$3,2,gen_random_uuid(),'[]',now()+interval '1 hour')", c, exam, first)
	s := Store{db}
	v, e := s.Ranking(ctx, token, c, exam, -1, 1)
	if e != nil {
		t.Fatal(e)
	}
	if v.Submitted != 13 || v.Eligible != 10 || v.Excluded != 3 || !v.Provisional || v.Total != 7 || v.KeyVersion != 0 || v.AsOf.IsZero() {
		t.Fatalf("coverage %+v", v)
	}
	ranks := []int{1, 2, 4, 5, 7, 8, 9}
	counts := []int{1, 2, 1, 2, 1, 1, 2}
	for i, r := range v.Items {
		if r.Rank != ranks[i] || r.Count != counts[i] {
			t.Fatal(v.Items)
		}
	}
	if v.Items[0].Percent != 110 || v.Items[5].Percent != 0 || v.Items[6].Percent != -10 {
		t.Fatal(v.Items)
	}
	for _, secret := range []string{"PRIVATE", "accountId", "attemptId", "feedback", "legacy-0", "answers"} {
		if strings.Contains(raw(v), secret) {
			t.Fatal("leak", secret)
		}
	}
	// Latest pending retry must not fall back, even for an exam with best policy.
	retry := uid()
	exec("INSERT INTO exam_attempts(center,id,exam_id,account_id,number,start_request,questions,due_at,submitted_at,receipt,reason,digest) VALUES($1,$2,$3,$4,3,gen_random_uuid(),$5,now()+interval '1 hour',now()+interval '3 seconds',gen_random_uuid(),'manual','fixture')", c, retry, exam, first, raw([]exams.Question{q}))
	small, e := s.Ranking(ctx, token, c, exam, 0, 999)
	if e != nil || small.Eligible != 9 || small.Excluded != 4 || len(small.Items) != 0 || small.Total != 0 || small.Page != 1 {
		t.Fatal(small, e)
	}
	publish(retry, 0, 200, 1, 0)
	latest, e := s.Ranking(ctx, token, c, exam, 0, 1)
	if e != nil || latest.Eligible != 10 || latest.Items[1].Count != 1 {
		t.Fatal(latest, e)
	}
	// Latest release within a key wins. Older releases remain immutable.
	publish(retry, 150, 200, 2, 0)
	updated, e := s.Ranking(ctx, token, c, exam, 0, 1)
	if e != nil || updated.Items[2].Count != 2 {
		t.Fatal(updated, e)
	}
	var old string
	if e = db.QueryRow("SELECT payload->>'score100' FROM marking_releases r JOIN marking_sheets s ON s.center=r.center AND s.id=r.sheet_id WHERE s.center=$1 AND s.attempt_id=$2 AND r.version=1", c, retry).Scan(&old); e != nil || old != "0" {
		t.Fatal(old, e)
	}
	// More than one page: ranks are computed before slicing, and ties stay whole.
	for i := 0; i < 25; i++ {
		learner, _ := account("student", "{}")
		id := attempt(learner, 1, 1)
		publish(id, 300+i, 200, 1, 0)
	}
	paged, e := s.Ranking(ctx, token, c, exam, 0, 2)
	if e != nil || paged.Page != 2 || paged.Items[0].Rank != 21 || paged.Eligible != 35 {
		t.Fatal(paged, e)
	}
	clamped, e := s.Ranking(ctx, token, c, exam, 0, 9999)
	if e != nil || clamped.Page != 2 {
		t.Fatal(clamped, e)
	}
	batch := uid()
	exec("INSERT INTO marking_regrade_batches(center,id,exam_id,actor_id,request_id,base_version,fingerprint,roster_hash,reason,changes,preview,expires_at) VALUES($1,$2,$3,$4,gen_random_uuid(),0,'x','x','test','[]','{}',now()+interval '1 hour')", c, batch, exam, actor)
	exec("INSERT INTO marking_key_versions(center,exam_id,version,batch_id,overrides) VALUES($1,$2,1,$3,'{}')", c, exam, batch)
	current, e := s.Ranking(ctx, token, c, exam, -1, 1)
	if e != nil || current.KeyVersion != 1 || current.Eligible != 0 || current.Excluded != 38 || len(current.Items) != 0 {
		t.Fatal(current, e)
	}
	historical, e := s.Ranking(ctx, token, c, exam, 0, 1)
	if e != nil || historical.Eligible != 35 {
		t.Fatal(historical, e)
	}
	if _, e = s.Ranking(ctx, token, c, exam, 99, 1); !errors.Is(e, Invalid) {
		t.Fatal("unknown key", e)
	}
	for _, h := range [][]byte{student, denied} {
		if _, e = s.Ranking(ctx, h, c, exam, 0, 1); !errors.Is(e, access.Denied) {
			t.Fatal("permission", e)
		}
	}
	if _, e = s.Ranking(ctx, token, "school", exam, 0, 1); !errors.Is(e, access.Denied) {
		t.Fatal("center boundary", e)
	}
	exec("UPDATE memberships SET active=false WHERE center=$1 AND account_id=$2", c, actor)
	if _, e = s.Ranking(ctx, token, c, exam, 0, 1); !errors.Is(e, access.Denied) {
		t.Fatal("revoked", e)
	}
}
