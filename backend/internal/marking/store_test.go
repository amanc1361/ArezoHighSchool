package marking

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

func TestVersionedMarkingAndBlindQueue(t *testing.T) {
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
	c := "marking-" + uid()
	exec("INSERT INTO centers(slug,title,description,position) VALUES($1,'مرکز تصحیح','',99)", c)
	names := []string{"candidate-" + uid(), "grader-" + uid(), "publisher-" + uid()}
	hashes := [][]byte{}
	var account int64
	for i, name := range names {
		var id int64
		if e = db.QueryRow("INSERT INTO accounts(username,display_name,password_hash) VALUES($1,$1,'unused') RETURNING id", name).Scan(&id); e != nil {
			t.Fatal(e)
		}
		role, grants := "student", "{}"
		if i == 1 {
			role, grants = "teacher", "{answers.grade,questions.analyze}"
		}
		if i == 2 {
			role, grants = "deputy", "{results.publish}"
		}
		exec("INSERT INTO memberships(account_id,center,role,grants) VALUES($1,$2,$3,$4)", id, c, role, grants)
		h := sha256.Sum256([]byte(name))
		hashes = append(hashes, h[:])
		exec("INSERT INTO sessions VALUES($1,$2,$3,now()+interval '1 hour')", h[:], id, c)
		if i == 0 {
			account = id
		}
	}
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
	qs := []exams.Question{}
	keys := []json.RawMessage{}
	for _, f := range fixtures {
		q := exams.Question{ID: uid(), Version: 1, Kind: f.Kind, FormatVersion: 1, Prompt: "صورت سؤال " + string(f.Kind), Body: f.Body, Points100: 100, Choices: []string{}}
		content, _ := json.Marshal(q)
		exec("INSERT INTO questions(center,id,author_id,current_version) VALUES($1,$2,$3,1)", c, q.ID, account)
		exec("INSERT INTO question_versions(center,question_id,version,content,structured_key,actor_id,request_id,fingerprint,answer_key) VALUES($1,$2,1,$3,$4,$5,gen_random_uuid(),'x',CASE WHEN $3::jsonb->>'kind'='single_choice' THEN 1 ELSE NULL END)", c, q.ID, string(content), string(f.Key), account)
		qs = append(qs, q)
		keys = append(keys, f.Key)
	}
	legacy := exams.Question{ID: uid(), Version: 1, Kind: questiontype.SingleChoice, FormatVersion: 1, Prompt: "قدیمی", Points100: 100, Choices: []string{"الف", "ب"}, Body: json.RawMessage(`{"options":[{"id":"legacy-0","text":"الف"},{"id":"legacy-1","text":"ب"}],"fixedOrder":false}`)}
	old := `{"prompt":"قدیمی","choices":["الف","ب"],"points100":100}`
	exec("INSERT INTO questions(center,id,author_id,current_version) VALUES($1,$2,$3,1)", c, legacy.ID, account)
	exec("INSERT INTO question_versions(center,question_id,version,content,answer_key,actor_id,request_id,fingerprint) VALUES($1,$2,1,$3,1,$4,gen_random_uuid(),'x')", c, legacy.ID, old, account)
	qs = append(qs, legacy)
	keys = append(keys, nil)
	answers := map[string]json.RawMessage{}
	values := []string{`{"selected":["b"]}`, `{"selected":["b"]}`, `{"values":{"p":false}}`, `{"values":{"a":true}}`, `{"values":{"a":"PRIVATE ANSWER","b":"wrong"}}`, `{"values":{"p":" "}}`, `{"text":"روش اجرا","fileIds":[]}`, `{"text":"فایل","fileIds":[]}`, `{"text":"اثر","fileIds":[]}`, `{"pairs":{"a":"y","b":"x"}}`, `{"selected":["legacy-1"]}`}
	for i, q := range qs {
		answers[q.ID] = json.RawMessage(values[i])
	}
	loc, _ := time.LoadLocation("Asia/Tehran")
	local := func(d time.Duration) string { return time.Now().Add(d).In(loc).Format("2006-01-02T15:04") }
	p := exams.Content{Title: "فرم تصحیح نسخه‌دار", Groups: []string{}, Users: []string{names[0]}, OpensLocal: local(-time.Hour), ClosesLocal: local(time.Hour), Minutes: 30, Questions: []exams.Selection{}, Rules: &exams.Rules{Attempts: 1, Backtracking: true, ResultMode: "manual"}}
	for _, q := range qs {
		p.Questions = append(p.Questions, exams.Selection{ID: q.ID, Version: 1})
	}
	policy := exams.Scoring{Version: 1, Method: "penalty", Wrong100: -25, Blank100: -10}
	makeSheet := func(p exams.Content, qs []exams.Question) (string, string, string) {
		t.Helper()
		examID, attempt := uid(), uid()
		opens, _ := time.ParseInLocation("2006-01-02T15:04", p.OpensLocal, loc)
		closes, _ := time.ParseInLocation("2006-01-02T15:04", p.ClosesLocal, loc)
		content, _ := json.Marshal(p)
		scoring, _ := json.Marshal(policy)
		exec("INSERT INTO exams(center,id,author_id,content,scoring,published_at,opens_at,closes_at,timezone) VALUES($1,$2,$3,$4,$5,now(),$6,$7,'Asia/Tehran')", c, examID, account, string(content), string(scoring), opens, closes)
		for i, q := range qs {
			b, _ := json.Marshal(q)
			var private any
			var old any
			if q.ID == legacy.ID {
				old = 1
			} else {
				for k, orig := range fixtures {
					if orig.Kind == q.Kind {
						private = string(keys[k])
						if q.Kind == questiontype.SingleChoice {
							old = 1
						}
						break
					}
				}
			}
			exec("INSERT INTO exam_questions(center,exam_id,position,question_id,question_version,content,answer_key,structured_key) VALUES($1,$2,$3,$4,1,$5,$6,$7)", c, examID, i, q.ID, string(b), old, private)
		}
		questions, _ := json.Marshal(qs)
		a, _ := json.Marshal(answers)
		exec("INSERT INTO exam_attempts(center,id,exam_id,account_id,number,start_request,questions,answers,due_at,submitted_at,receipt,reason,digest) VALUES($1,$2,$3,$4,1,gen_random_uuid(),$5,$6,now()+interval '1 hour',now(),gen_random_uuid(),'manual','receipt-hash')", c, attempt, examID, account, string(questions), string(a))
		var sheet string
		if e = db.QueryRow("SELECT id FROM marking_sheets WHERE center=$1 AND attempt_id=$2", c, attempt).Scan(&sheet); e != nil {
			t.Fatal(e)
		}
		return examID, attempt, sheet
	}
	s := Store{DB: db}
	examID, attempt, id := makeSheet(p, qs)
	queue, e := s.Queue(ctx, hashes[1], c, examID, 1)
	if e != nil || len(queue.Items) != 1 {
		t.Fatal(queue, e)
	}
	sheet, e := s.Read(ctx, hashes[1], c, id)
	if e != nil || sheet.Preview.Pending != 3 || sheet.Preview.Score100 != nil || len(sheet.Tasks) != 3 {
		t.Fatal("provisional", sheet, e)
	}
	body, _ := json.Marshal(sheet)
	for _, secret := range []string{names[0], attempt, "receipt-hash", "account_id"} {
		if strings.Contains(string(body), secret) {
			t.Fatal("blind queue identity", secret)
		}
	}
	pubOnly, e := s.Read(ctx, hashes[2], c, id)
	if e != nil || len(pubOnly.Tasks) != 0 || len(pubOnly.Files) != 0 {
		t.Fatal("publisher private marking", e)
	}
	if _, e = s.Read(ctx, hashes[0], c, id); !errors.Is(e, access.Denied) {
		t.Fatal("student grading", e)
	}
	if _, e = s.Read(ctx, hashes[1], "academy", id); !errors.Is(e, access.Denied) {
		t.Fatal("cross center", e)
	}
	candidate, e := s.Candidate(ctx, hashes[0], c, attempt, 0)
	if e != nil || candidate.Available || candidate.Report != nil {
		t.Fatal("unreleased leak", candidate, e)
	}
	if _, e = s.Publish(ctx, hashes[2], c, id, Publication{RequestID: uid(), ExpectedRevision: sheet.Revision, Reason: "انتشار"}); !errors.Is(e, Pending) {
		t.Fatal("incomplete release", e)
	}
	if _, e = s.Publish(ctx, hashes[1], c, id, Publication{RequestID: uid(), ExpectedRevision: sheet.Revision, Reason: "انتشار"}); !errors.Is(e, access.Denied) {
		t.Fatal("grader published", e)
	}
	for i, score := range []int{40, 0, 100} {
		cmd := Assessment{RequestID: uid(), ExpectedRevision: sheet.Revision, Scores: map[string]int{"p": score}, Feedback: "بازخورد ارزیابی", Reason: "ارزیابی اولیه"}
		q := qs[i+6]
		invalid := cmd
		invalid.RequestID = uid()
		invalid.Scores = map[string]int{}
		if _, e = s.Assess(ctx, hashes[1], c, id, q.ID, invalid); !errors.Is(e, Invalid) {
			t.Fatal("omitted zero", e)
		}
		saved, e := s.Assess(ctx, hashes[1], c, id, q.ID, cmd)
		if e != nil {
			t.Fatal(e)
		}
		again, e := s.Assess(ctx, hashes[1], c, id, q.ID, cmd)
		if e != nil || again.Revision != saved.Revision {
			t.Fatal("idempotent grade", e)
		}
		stale := cmd
		stale.RequestID = uid()
		if _, e = s.Assess(ctx, hashes[1], c, id, q.ID, stale); !errors.Is(e, Conflict) {
			t.Fatal("two graders", e)
		}
		sheet = saved
	}
	if sheet.Preview.Pending != 0 || sheet.Preview.Score100 == nil || *sheet.Preview.Score100 != 605 {
		t.Fatal("score total", sheet.Preview)
	}
	cmd := Publication{RequestID: uid(), ExpectedRevision: sheet.Revision, Reason: "پذیرش نمرات"}
	var published [2]Report
	var errs [2]error
	var wg sync.WaitGroup
	for i := range published {
		wg.Add(1)
		go func(i int) { defer wg.Done(); published[i], errs[i] = s.Publish(ctx, hashes[2], c, id, cmd) }(i)
	}
	wg.Wait()
	if errs[0] != nil || errs[1] != nil || published[0].Version != 1 || published[1].Version != 1 {
		t.Fatal("one release", errs, published)
	}
	// New releases retain private rubric evidence, while legacy releases and
	// missing presentation coverage are deliberately excluded from its mean.
	for _, q := range qs[6:9] {
		exec("INSERT INTO exam_question_presentations(center,attempt_id,question_id,question_version) VALUES($1,$2,$3,1)", c, attempt, q.ID)
	}
	for n := 1; n <= 11; n++ {
		var learner int64
		if e = db.QueryRow("INSERT INTO accounts(username,display_name,password_hash) VALUES($1,'fixture','unused') RETURNING id", uid()).Scan(&learner); e != nil {
			t.Fatal(e)
		}
		clone := uid()
		exec("INSERT INTO exam_attempts(center,id,exam_id,account_id,number,start_request,questions,answers,due_at,submitted_at,receipt,reason,digest) SELECT center,$3::uuid,exam_id,$4,1,gen_random_uuid(),questions,answers,due_at,now(),gen_random_uuid(),'manual','fixture' FROM exam_attempts WHERE center=$1 AND id=$2", c, attempt, clone, learner)
		var clonedSheet string
		if e = db.QueryRow("SELECT id FROM marking_sheets WHERE center=$1 AND attempt_id=$2", c, clone).Scan(&clonedSheet); e != nil {
			t.Fatal(e)
		}
		exec("INSERT INTO marking_releases(center,sheet_id,version,revision,payload) SELECT center,$3::uuid,1,1,payload FROM marking_releases WHERE center=$1 AND sheet_id=$2 AND version=1", c, id, clonedSheet)
		if n != 11 {
			exec("INSERT INTO exam_question_presentations(center,attempt_id,question_id,question_version) SELECT center,$3::uuid,question_id,question_version FROM exam_question_presentations WHERE center=$1 AND attempt_id=$2", c, attempt, clone)
		}
		if n != 10 {
			exec("INSERT INTO marking_release_rubrics SELECT center,$3::uuid,release_version,question_id,question_version,definition_hash,criteria FROM marking_release_rubrics WHERE center=$1 AND sheet_id=$2 AND release_version=1", c, id, clonedSheet)
		}
	}
	rubricMean := func(want float64) {
		t.Helper()
		v, err := s.Analysis(ctx, hashes[1], c, examID, 0, 1)
		if err != nil {
			t.Fatal(err)
		}
		a := v.Questions[6]
		if a.Observed != 11 || a.Excluded != 1 || a.Rubric == nil || a.Rubric.Captured != 10 || a.Rubric.Unavailable != 1 || len(a.Rubric.Groups) != 1 {
			t.Fatalf("rubric coverage: %+v", a)
		}
		g := a.Rubric.Groups[0]
		if g.Sample != 10 || g.Criteria[0].MeanScore100 == nil || *g.Criteria[0].MeanScore100 != want {
			t.Fatalf("rubric mean: %+v want %v", g, want)
		}
		if v.Questions[7].Rubric.Groups[0].Criteria[0].Zero != 10 || v.Questions[8].Rubric.Groups[0].Criteria[0].Full != 10 {
			t.Fatal("explicit zero/full rubric scores")
		}
		raw, _ := json.Marshal(v)
		for _, secret := range []string{"PRIVATE", "modelResponse", "guide", "fileIds", "accountId", "attemptId"} {
			if strings.Contains(string(raw), secret) {
				t.Fatal("analytical private leak", secret)
			}
		}
	}
	rubricMean(40)
	var captured int
	if e = db.QueryRow("SELECT count(*) FROM marking_release_rubrics WHERE center=$1 AND sheet_id=$2 AND release_version=1", c, id).Scan(&captured); e != nil || captured != 3 {
		t.Fatal("idempotent rubric capture", captured, e)
	}
	if _, err := db.Exec("UPDATE marking_release_rubrics SET criteria='[]' WHERE center=$1 AND sheet_id=$2", c, id); err == nil {
		t.Fatal("rubric snapshot mutable")
	}
	if _, err := db.Exec("DELETE FROM marking_release_rubrics WHERE center=$1 AND sheet_id=$2", c, id); err == nil {
		t.Fatal("rubric snapshot deleted")
	}
	candidate, e = s.Candidate(ctx, hashes[0], c, attempt, 0)
	if e != nil || !candidate.Available || *candidate.Report.Score100 != 605 {
		t.Fatal(candidate, e)
	}
	body, _ = json.Marshal(candidate)
	for _, secret := range []string{"PRIVATE", "criteria", "correct", "structured", "fileIds"} {
		if strings.Contains(string(body), secret) {
			t.Fatal("candidate key leak", secret)
		}
	}
	corrected, e := s.Assess(ctx, hashes[1], c, id, qs[6].ID, Assessment{RequestID: uid(), ExpectedRevision: sheet.Revision, Scores: map[string]int{"p": 30}, Feedback: "بازبینی روش", Reason: "اصلاح با حفظ نسخهٔ قبلی"})
	if e != nil {
		t.Fatal(e)
	}
	rubricMean(40) // Unpublished marks cannot change released criterion means.
	oldReport, e := s.Candidate(ctx, hashes[0], c, attempt, 0)
	if e != nil || *oldReport.Report.Score100 != 605 {
		t.Fatal("unpublished correction leaked", e)
	}
	// Publication and its rubric evidence are one transaction, including rollback.
	trial, err := db.BeginTx(ctx, nil)
	if err != nil {
		t.Fatal(err)
	}
	rec, err := load(ctx, trial, c, id)
	if err != nil {
		trial.Rollback()
		t.Fatal(err)
	}
	staged, err := createRelease(ctx, trial, c, &rec, nil, "rollback acceptance")
	if err != nil {
		trial.Rollback()
		t.Fatal(err)
	}
	var stagedCount int
	err = trial.QueryRowContext(ctx, "SELECT count(*) FROM marking_release_rubrics WHERE center=$1 AND sheet_id=$2 AND release_version=$3", c, id, staged.Version).Scan(&stagedCount)
	trial.Rollback()
	if err != nil || stagedCount != 3 {
		t.Fatal("transactional rubric staging", stagedCount, err)
	}
	var remaining int
	if err = db.QueryRow("SELECT (SELECT count(*) FROM marking_release_rubrics WHERE center=$1 AND sheet_id=$2 AND release_version=2)+(SELECT count(*) FROM marking_releases WHERE center=$1 AND sheet_id=$2 AND version=2)", c, id).Scan(&remaining); err != nil || remaining != 0 {
		t.Fatal("partial publication after rollback", remaining, err)
	}
	v2, e := s.Publish(ctx, hashes[2], c, id, Publication{RequestID: uid(), ExpectedRevision: corrected.Revision, Reason: "انتشار اصلاح"})
	if e != nil || v2.Version != 2 || *v2.Score100 != 595 {
		t.Fatal(v2, e)
	}
	rubricMean(39) // Nine historic 40s and one newly published 30.
	oldReport, e = s.Candidate(ctx, hashes[0], c, attempt, 1)
	if e != nil || *oldReport.Report.Score100 != 605 {
		t.Fatal("old version overwritten", e)
	}
	replay, e := s.Publish(ctx, hashes[2], c, id, cmd)
	if e != nil || replay.Version != 1 {
		t.Fatal("old release retry", e)
	}
	if _, e = db.Exec("UPDATE marking_releases SET payload='{}' WHERE center=$1", c); e == nil {
		t.Fatal("release mutation")
	}
	if _, e = db.Exec("DELETE FROM marking_events WHERE center=$1", c); e == nil {
		t.Fatal("history mutation")
	}
	testReviewAndAppeals(t, db, c, id, attempt, qs[6].ID, qs[0].ID, hashes, names)

	autoManual := p
	autoManual.Title = "انتشار خودکار معیار دستی"
	autoRules := *p.Rules
	autoRules.ResultMode = "scheduled"
	autoRules.ResultLocal = local(-time.Minute)
	autoManual.Rules = &autoRules
	_, _, autoSheet := makeSheet(autoManual, qs[6:7])
	provisional, err := s.Read(ctx, hashes[1], c, autoSheet)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = s.Assess(ctx, hashes[1], c, autoSheet, qs[6].ID, Assessment{RequestID: uid(), ExpectedRevision: provisional.Revision, Scores: map[string]int{"p": 60}, Reason: "تأیید انتشار خودکار", Feedback: "عمومی"}); err != nil {
		t.Fatal(err)
	}
	var autoCaptured int
	if err = db.QueryRow("SELECT count(*) FROM marking_release_rubrics WHERE center=$1 AND sheet_id=$2 AND release_version=1", c, autoSheet).Scan(&autoCaptured); err != nil || autoCaptured != 1 {
		t.Fatal("automatic manual rubric capture", autoCaptured, err)
	}

	// Automatic release follows the last exception or scheduled publication time.
	backlogCounter := 0
	for _, mode := range []string{"after_due", "scheduled"} {
		for _, future := range []bool{true, false} {
			// A real bounded queue: 26 manual sheets sort before the target. One pass
			// cannot reach it; subsequent worker passes must still release due results.
			for n := 0; n < 26; n++ {
				backlogCounter++
				backlog := p
				backlog.Title = "صف دستی پذیرش"
				backlog.Questions = p.Questions[:1]
				_, _, sheet := makeSheet(backlog, qs[:1])
				exec("UPDATE marking_sheets SET id=$3 WHERE center=$1 AND id=$2", c, sheet, fmt.Sprintf("00000000-0000-0000-0000-%012d", backlogCounter))
			}

			auto := p
			auto.Title = "خودکار"
			auto.Questions = p.Questions[:1]
			auto.OpensLocal = local(-2 * time.Hour)
			auto.ClosesLocal = local(-time.Hour)
			rules := *p.Rules
			rules.ResultMode = mode
			rules.ResultLocal = local(-time.Minute)
			rules.Exceptions = []exams.Exception{{Username: names[0], ClosesLocal: local(-time.Minute)}}
			if future {
				rules.Exceptions[0].ClosesLocal = local(time.Hour)
				rules.ResultLocal = local(time.Hour)
			}
			auto.Rules = &rules
			_, a, originalSheetID := makeSheet(auto, qs[:1])
			sheetID := fmt.Sprintf("ffffffff-ffff-ffff-ffff-%012d", backlogCounter)
			exec("UPDATE marking_sheets SET id=$3 WHERE center=$1 AND id=$2", c, originalSheetID, sheetID)
			if err := s.Tick(ctx); err != nil {
				t.Fatal("first bounded pass", err)
			}
			var firstPass int
			if err := db.QueryRow("SELECT count(*) FROM marking_releases WHERE center=$1 AND sheet_id=$2", c, sheetID).Scan(&firstPass); err != nil || firstPass != 0 {
				t.Fatal("target skipped the 26-sheet backlog", firstPass, err)
			}
			if err := drainMarkingAcceptance(ctx, s, db); err != nil {
				t.Fatal("worker", err)
			}
			var count int
			if err := db.QueryRow("SELECT count(*) FROM marking_releases WHERE center=$1 AND sheet_id=$2", c, sheetID).Scan(&count); err != nil || (!future && count != 1) || (future && count != 0) {
				t.Fatal("worker release timing", mode, future, count, err)
			}
			v, err := s.Candidate(ctx, hashes[0], c, a, 0)
			if err != nil || v.Available == future {
				t.Fatal("automatic timing", mode, future, v, err)
			}
		}
	}

	exec("INSERT INTO center_policies(center) VALUES($1)", c)
	exec("UPDATE centers SET candidate_groups_enabled=true WHERE slug=$1", c)
	if _, e = s.Candidate(ctx, hashes[0], c, attempt, 0); !errors.Is(e, Missing) {
		t.Fatal("revoked participation", e)
	}
	exec("UPDATE exams SET deleted_at=now() WHERE center=$1 AND id=$2", c, examID)
	if _, e = s.Read(ctx, hashes[1], c, id); !errors.Is(e, Missing) {
		t.Fatal("deleted exam", e)
	}
}
