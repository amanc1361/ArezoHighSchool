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

func TestAnalysisVersionsCoverageAndReadOnly(t *testing.T) {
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
	c := "analysis-" + uid()
	exec("INSERT INTO centers VALUES($1,'تحلیل','','Asia/Tehran',99)", c)
	var actor int64
	token := uid()
	hash := sha256.Sum256([]byte(token))
	if e = db.QueryRow("INSERT INTO accounts(username,display_name,password_hash) VALUES($1,'تحلیل','unused') RETURNING id", token).Scan(&actor); e != nil {
		t.Fatal(e)
	}
	exec("INSERT INTO memberships(account_id,center,role,grants) VALUES($1,$2,'teacher','{questions.analyze}')", actor, c)
	exec("INSERT INTO sessions VALUES($1,$2,$3,now()+interval '1 hour')", hash[:], actor, c)
	exam, qid := uid(), uid()
	q := exams.Question{ID: qid, Version: 1, Prompt: "صورت عمومی", Choices: []string{"الف", "ب"}, Points100: 100}
	exec("INSERT INTO questions(center,id,author_id,current_version) VALUES($1,$2,$3,1)", c, qid, actor)
	for _, version := range []int{1, 2} {
		exec("INSERT INTO question_versions(center,question_id,version,content,answer_key,actor_id,request_id,fingerprint) VALUES($1,$2,$3,$4,0,$5,gen_random_uuid(),'x')", c, qid, version, marshal(q), actor)
	}
	exec("INSERT INTO exams(center,id,author_id,content,scoring,published_at,opens_at,closes_at,timezone) VALUES($1,$2,$3,$4,'{}',now(),now()-interval '1 hour',now()+interval '1 hour','Asia/Tehran')", c, exam, actor, marshal(exams.Content{Title: "تحلیل مستقل"}))
	exec("INSERT INTO exam_questions(center,exam_id,position,question_id,question_version,content,answer_key) VALUES($1,$2,0,$3,1,$4,0)", c, exam, qid, marshal(q))
	empty, e := (Store{db}).Analysis(ctx, hash[:], c, exam, 0, 1)
	if e != nil || empty.Scores.Released != 0 || empty.Scores.Pending != 0 || empty.Scores.MeanPercent != nil || empty.Scores.Bands[0].Percent != nil || empty.Questions[0].Options[0].Percent != nil {
		t.Fatal("empty distributions", empty, e)
	}
	// Twelve learners: 10 same-version presentations, one historical unknown,
	// one presentation of another version. No inferred backfill.
	var learner int64
	var firstAttempt, firstSheet string
	for n := 0; n < 12; n++ {
		if e = db.QueryRow("INSERT INTO accounts(username,display_name,password_hash) VALUES($1,'PRIVATE CANDIDATE','unused') RETURNING id", uid()).Scan(&learner); e != nil {
			t.Fatal(e)
		}
		attempt := uid()
		answers := map[string]any{qid: map[string]any{"selected": []string{"legacy-0"}}}
		if n == 9 {
			answers = map[string]any{}
		}
		exec("INSERT INTO exam_attempts(center,id,exam_id,account_id,number,start_request,questions,answers,due_at,submitted_at,receipt,reason,digest) VALUES($1,$2,$3,$4,1,gen_random_uuid(),$5,$6,now()+interval '1 hour',now(),gen_random_uuid(),'manual','test')", c, attempt, exam, learner, marshal([]exams.Question{normalizedQuestion(q)}), marshal(answers))
		if n != 10 {
			version := 1
			if n == 11 {
				version = 2
			}
			exec("INSERT INTO exam_question_presentations(center,attempt_id,question_id,question_version) VALUES($1,$2,$3,$4)", c, attempt, qid, version)
		}
		var sheet string
		if e = db.QueryRow("SELECT id FROM marking_sheets WHERE center=$1 AND attempt_id=$2", c, attempt).Scan(&sheet); e != nil {
			t.Fatal(e)
		}
		score := 100
		if n == 7 {
			score = 0
		}
		if n == 8 {
			score = 50
		}
		if n == 9 {
			score = 0
		}
		report := Report{Title: "تحلیل مستقل", Version: 1, Rows: []ResultRow{{QuestionID: qid, Score100: &score, Points100: 100, Feedback: "PRIVATE FEEDBACK"}}, Score100: &score, Points100: 100}
		exec("INSERT INTO marking_releases(center,sheet_id,version,revision,payload) VALUES($1,$2,1,1,$3)", c, sheet, marshal(report))
		if n == 0 {
			firstAttempt, firstSheet = attempt, sheet
		}
	}
	// An older submission of the last learner is excluded; active retry doesn't
	// hide that learner's already submitted attempt.
	exec("INSERT INTO exam_attempts(center,exam_id,account_id,number,start_request,questions,answers,due_at,submitted_at,receipt,reason,digest) VALUES($1,$2,$3,2,gen_random_uuid(),'[]','{}',now(),now()-interval '1 day',gen_random_uuid(),'manual','test')", c, exam, learner)
	exec("INSERT INTO exam_attempts(center,exam_id,account_id,number,start_request,questions,due_at) VALUES($1,$2,$3,3,gen_random_uuid(),'[]',now()+interval '1 hour')", c, exam, learner)
	s := Store{db}
	fingerprint := func() string {
		var x string
		if e = db.QueryRow("SELECT md5(string_agg(row_to_json(s)::text,'' ORDER BY id)) FROM marking_sheets s WHERE center=$1", c).Scan(&x); e != nil {
			t.Fatal(e)
		}
		return x
	}
	before := fingerprint()
	v, e := s.Analysis(ctx, hash[:], c, exam, -1, 1)
	if e != nil {
		t.Fatal(e)
	}
	if v.Submitted != 12 || v.Started != 12 || v.RepeatSubmissions != 1 || v.Active != 1 || len(v.Questions) != 1 {
		t.Fatalf("cohort: %+v", v)
	}
	if v.Reliability.Sample != 10 || v.Reliability.Excluded != 2 || v.Reliability.Status != "too_few_questions" || v.Reliability.Alpha != nil || v.Questions[0].Discrimination.Sample != 10 {
		t.Fatalf("psychometric cohort: %+v", v.Reliability)
	}
	a := v.Questions[0]
	if a.Observed != 10 || a.Excluded != 2 || a.Answered != 9 || a.Blank != 1 || a.Correct != 7 || a.Wrong != 1 || a.Partial != 1 || a.Pending != 0 || a.Evaluated != 10 || a.CorrectPercent == nil || *a.CorrectPercent != 70 || a.MeanPercent == nil || *a.MeanPercent != 75 {
		t.Fatalf("counts: %+v", a)
	}
	if len(a.Options) != 2 || a.Options[0].ID != "legacy-0" || a.Options[0].Count != 9 || a.Options[0].Percent == nil || *a.Options[0].Percent != 90 || a.Options[1].Count != 0 {
		t.Fatalf("option distribution: %+v", a.Options)
	}
	if v.Scores.Released != 12 || v.Scores.Pending != 0 || v.Scores.Bands[1].Count != 2 || v.Scores.Bands[3].Count != 1 || v.Scores.Bands[4].Count != 9 || v.Scores.MeanPercent == nil {
		t.Fatalf("score distribution: %+v", v.Scores)
	}
	if before != fingerprint() {
		t.Fatal("analysis initialized or changed evaluations")
	}
	raw := marshal(v)
	for _, secret := range []string{"PRIVATE", "isCorrect", "feedback", "accountId", "attemptId", "answer_key", "structuredKey"} {
		if strings.Contains(raw, secret) {
			t.Fatal("private data", secret)
		}
	}
	catalog, e := s.AnalysisCatalog(ctx, hash[:], c, 1)
	if e != nil || len(catalog.Items) != 1 {
		t.Fatal("catalog", catalog, e)
	}
	if _, e = s.Analysis(ctx, hash[:], c, exam, 99, 1); !errors.Is(e, Invalid) {
		t.Fatal("invalid key", e)
	}
	// A newer release supersedes only its matching key version.
	batch := uid()
	exec("INSERT INTO marking_regrade_batches(center,id,exam_id,actor_id,request_id,base_version,fingerprint,roster_hash,reason,changes,preview,expires_at) VALUES($1,$2,$3,$4,gen_random_uuid(),0,'x','x','test','[]','{}',now()+interval '1 hour')", c, batch, exam, actor)
	exec("INSERT INTO marking_key_versions(center,exam_id,version,batch_id,overrides) VALUES($1,$2,1,$3,'{}')", c, exam, batch)
	v, e = s.Analysis(ctx, hash[:], c, exam, -1, 1)
	if e != nil || v.KeyVersion != 1 || v.Questions[0].Pending != 9 || v.Questions[0].CorrectPercent != nil || v.Scores.Released != 0 || v.Scores.Pending != 12 {
		t.Fatal("unreleased current key", v, e)
	}
	score := 0
	report := Report{KeyVersion: 1, Rows: []ResultRow{{QuestionID: qid, Score100: &score}}, Score100: &score, Points100: 100}
	exec("INSERT INTO marking_releases(center,sheet_id,version,revision,payload) VALUES($1,$2,2,2,$3)", c, firstSheet, marshal(report))
	old, e := s.Analysis(ctx, hash[:], c, exam, 0, 1)
	if e != nil || old.Questions[0].Correct != 7 || old.Scores.Released != 12 {
		t.Fatal("historic release changed", e)
	}
	current, e := s.Analysis(ctx, hash[:], c, exam, 1, 1)
	if e != nil || current.Questions[0].Wrong != 1 || current.Questions[0].Pending != 8 || current.Scores.Released != 1 || current.Scores.Pending != 11 || current.Scores.MeanPercent != nil || current.Scores.Bands[1].Percent != nil {
		t.Fatal("current release", current, e)
	}
	// Remove a presentation only by choosing a new attempt, not altering history.
	exec("INSERT INTO exam_attempts(center,exam_id,account_id,number,start_request,questions,answers,due_at,submitted_at,receipt,reason,digest) SELECT center,exam_id,account_id,2,gen_random_uuid(),questions,answers,due_at,now()+interval '1 second',gen_random_uuid(),'manual','test' FROM exam_attempts WHERE center=$1 AND id=$2", c, firstAttempt)
	small, e := s.Analysis(ctx, hash[:], c, exam, 0, 1)
	if e != nil || small.Questions[0].Observed != 9 || small.Questions[0].CorrectPercent != nil || small.Questions[0].MeanPercent != nil || small.Questions[0].Options[0].Percent != nil || small.Questions[0].Options[0].Count != 8 || small.Scores.Released != 11 {
		t.Fatal("insufficient data", small, e)
	}
	if _, e = s.Analysis(ctx, hash[:], "school", exam, 0, 1); !errors.Is(e, access.Denied) {
		t.Fatal("cross center", e)
	}
	emptyPage, e := s.Analysis(ctx, hash[:], c, exam, 0, 2)
	if e != nil || len(emptyPage.Questions) != 0 || emptyPage.Total != 1 {
		t.Fatal("question pagination", emptyPage, e)
	}
	exec("UPDATE exams SET deleted_at=now() WHERE center=$1 AND id=$2", c, exam)
	if _, e = s.Analysis(ctx, hash[:], c, exam, 0, 1); !errors.Is(e, Missing) {
		t.Fatal("deleted exam", e)
	}
	exec("UPDATE memberships SET grants='{}' WHERE center=$1 AND account_id=$2", c, actor)
	if _, e = s.Analysis(ctx, hash[:], c, exam, 0, 1); !errors.Is(e, access.Denied) {
		t.Fatal("revocation", e)
	}
}
