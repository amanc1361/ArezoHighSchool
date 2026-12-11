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
	"testing"
)

func TestPsychometricPublishedCommonCohort(t *testing.T) {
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
	marshal := func(v any) string {
		b, e := json.Marshal(v)
		if e != nil {
			t.Fatal(e)
		}
		return string(b)
	}
	c := "psych-" + uid()
	exec("INSERT INTO centers VALUES($1,'روان‌سنجی','','Asia/Tehran',99)", c)
	var actor int64
	name := uid()
	hash := sha256.Sum256([]byte(name))
	if e = db.QueryRow("INSERT INTO accounts(username,display_name,password_hash) VALUES($1,'PRIVATE NAME','unused') RETURNING id", name).Scan(&actor); e != nil {
		t.Fatal(e)
	}
	exec("INSERT INTO memberships(account_id,center,role,grants) VALUES($1,$2,'teacher','{questions.analyze}')", actor, c)
	exec("INSERT INTO sessions VALUES($1,$2,$3,now()+interval '1 hour')", hash[:], actor, c)
	exam := uid()
	exec("INSERT INTO exams(center,id,author_id,content,scoring,published_at,opens_at,closes_at,timezone) VALUES($1,$2,$3,$4,'{}',now(),now()-interval '1 hour',now()+interval '1 hour','Asia/Tehran')", c, exam, actor, marshal(exams.Content{Title: "روان‌سنجی", Rules: &exams.Rules{ResultMode: "manual", Attempts: 1}}))
	qs := []exams.Question{}
	for i, points := range []int{100, 200, 300} {
		q := normalizedQuestion(exams.Question{ID: uid(), Version: 1, Prompt: "سؤال", Points100: points, Choices: []string{"الف", "ب"}})
		qs = append(qs, q)
		exec("INSERT INTO questions(center,id,author_id,current_version) VALUES($1,$2,$3,1)", c, q.ID, actor)
		exec(`INSERT INTO question_versions(center,question_id,version,content,answer_key,structured_key,actor_id,request_id,fingerprint) VALUES($1,$2,1,$3,0,'{"correct":["legacy-0"]}',$4,gen_random_uuid(),'x')`, c, q.ID, marshal(q), actor)
		exec(`INSERT INTO exam_questions(center,exam_id,position,question_id,question_version,content,answer_key,structured_key) VALUES($1,$2,$3,$4,1,$5,0,'{"correct":["legacy-0"]}')`, c, exam, i, q.ID, marshal(q))
	}
	var firstSheet string
	var firstLearner int64
	for n := 0; n < 37; n++ {
		var learner int64
		if e = db.QueryRow("INSERT INTO accounts(username,display_name,password_hash) VALUES($1,'PRIVATE COHORT','unused') RETURNING id", uid()).Scan(&learner); e != nil {
			t.Fatal(e)
		}
		snapshots := append([]exams.Question(nil), qs...)
		if n == 32 {
			snapshots[2].Version = 2
		}
		attempt := uid()
		exec("INSERT INTO exam_attempts(center,id,exam_id,account_id,number,start_request,questions,due_at,submitted_at,receipt,reason,digest) VALUES($1,$2,$3,$4,1,gen_random_uuid(),$5,now()+interval '1 hour',now(),gen_random_uuid(),'manual','test')", c, attempt, exam, learner, marshal(snapshots))
		for i, q := range qs {
			if n == 31 && i == 2 {
				continue
			}
			version := 1
			if n == 36 && i == 2 {
				version = 2
			}
			exec("INSERT INTO exam_question_presentations(center,attempt_id,question_id,question_version) VALUES($1,$2,$3,$4)", c, attempt, q.ID, version)
		}
		var sheet string
		if e = db.QueryRow("SELECT id FROM marking_sheets WHERE center=$1 AND attempt_id=$2", c, attempt).Scan(&sheet); e != nil {
			t.Fatal(e)
		}
		if n == 0 {
			firstSheet, firstLearner = sheet, learner
		}
		if n == 30 {
			continue
		}
		rows := []ResultRow{}
		total := 0
		for _, q := range qs {
			score := 0
			if n%2 == 1 {
				score = q.Points100
			}
			total += score
			rows = append(rows, ResultRow{QuestionID: q.ID, Points100: q.Points100, Score100: &score})
		}
		report := Report{Score100: &total, Points100: 600, Rows: rows}
		if n == 33 {
			total++
		}
		if n == 34 {
			report.Score100 = nil
			report.Pending = 1
		}
		if n == 35 {
			report.Rows[2].QuestionID = qs[0].ID
		}
		exec("INSERT INTO marking_releases(center,sheet_id,version,revision,payload) VALUES($1,$2,1,1,$3)", c, sheet, marshal(report))
	}
	exec("INSERT INTO exam_attempts(center,exam_id,account_id,number,start_request,questions,due_at) VALUES($1,$2,$3,2,gen_random_uuid(),'[]',now()+interval '1 hour')", c, exam, firstLearner)
	exec("INSERT INTO exam_attempts(center,exam_id,account_id,number,start_request,questions,due_at,submitted_at,receipt,reason,digest) VALUES($1,$2,$3,3,gen_random_uuid(),'[]',now(),now()-interval '1 day',gen_random_uuid(),'manual','old')", c, exam, firstLearner)
	s := Store{db}
	v, e := s.Analysis(ctx, hash[:], c, exam, 0, 1)
	if e != nil {
		t.Fatal(e)
	}
	r := v.Reliability
	if v.Submitted != 37 || v.RepeatSubmissions != 1 || v.Active != 1 || r.Sample != 30 || r.Excluded != 7 || r.NoReport != 2 || r.Unobserved != 2 || r.Incompatible != 3 {
		t.Fatalf("cohort: %+v", v)
	}
	closeMetric(t, r.Alpha, 11.0/12)
	for _, q := range v.Questions {
		closeMetric(t, q.Discrimination.Correlation, 1)
		if q.Discrimination.Sample != 30 {
			t.Fatal(q)
		}
	}
	page, e := s.Analysis(ctx, hash[:], c, exam, 0, 2)
	if e != nil || len(page.Questions) != 0 {
		t.Fatal(e)
	}
	closeMetric(t, page.Reliability.Alpha, 11.0/12)
	batch := uid()
	exec("INSERT INTO marking_regrade_batches(center,id,exam_id,actor_id,request_id,base_version,fingerprint,roster_hash,reason,changes,preview,expires_at) VALUES($1,$2,$3,$4,gen_random_uuid(),0,'x','x','test','[]','{}',now()+interval '1 hour')", c, batch, exam, actor)
	exec("INSERT INTO marking_key_versions(center,exam_id,version,batch_id,overrides) VALUES($1,$2,1,$3,'{}')", c, exam, batch)
	current, e := s.Analysis(ctx, hash[:], c, exam, -1, 1)
	if e != nil || current.Reliability.Sample != 0 || current.Reliability.NoReport != 37 || current.Reliability.Alpha != nil {
		t.Fatal("unreleased key", current, e)
	}
	rows := []ResultRow{}
	total := 0
	for _, q := range qs {
		x := q.Points100
		total += x
		rows = append(rows, ResultRow{QuestionID: q.ID, Points100: q.Points100, Score100: &x})
	}
	exec("INSERT INTO marking_releases(center,sheet_id,version,revision,payload) VALUES($1,$2,2,2,$3)", c, firstSheet, marshal(Report{KeyVersion: 1, Rows: rows, Score100: &total, Points100: 600}))
	current, e = s.Analysis(ctx, hash[:], c, exam, 1, 1)
	if e != nil || current.Reliability.Sample != 1 || current.Reliability.Alpha != nil || current.Reliability.Status != "insufficient_sample" {
		t.Fatal("partial new key", current, e)
	}
	old, e := s.Analysis(ctx, hash[:], c, exam, 0, 1)
	if e != nil {
		t.Fatal(e)
	}
	closeMetric(t, old.Reliability.Alpha, 11.0/12)
	exec("UPDATE memberships SET grants='{}' WHERE center=$1 AND account_id=$2", c, actor)
	if _, e = s.Analysis(ctx, hash[:], c, exam, 0, 1); !errors.Is(e, access.Denied) {
		t.Fatal("revocation", e)
	}
}
