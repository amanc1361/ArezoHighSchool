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
	"math"
	"os"
	"strings"
	"testing"
)

func TestGroupComparisonUsesStartEvidenceAndPublishedScores(t *testing.T) {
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
	c := "comparison-" + uid()
	exec("INSERT INTO centers VALUES($1,'مقایسه','','Asia/Tehran',99)", c)
	var actor int64
	name := uid()
	hash := sha256.Sum256([]byte(name))
	if e = db.QueryRow("INSERT INTO accounts(username,display_name,password_hash) VALUES($1,'PRIVATE NAME','unused') RETURNING id", name).Scan(&actor); e != nil {
		t.Fatal(e)
	}
	exec("INSERT INTO memberships(account_id,center,role,grants) VALUES($1,$2,'teacher','{questions.analyze}')", actor, c)
	exec("INSERT INTO sessions VALUES($1,$2,$3,now()+interval '1 hour')", hash[:], actor, c)
	exam, qid, groupA, groupB := uid(), uid(), uid(), uid()
	q := normalizedQuestion(exams.Question{ID: qid, Version: 1, Prompt: "صورت", Points100: 100, Choices: []string{"الف", "ب"}})
	exec("INSERT INTO questions(center,id,author_id,current_version) VALUES($1,$2,$3,1)", c, qid, actor)
	exec(`INSERT INTO question_versions(center,question_id,version,content,answer_key,structured_key,actor_id,request_id,fingerprint) VALUES($1,$2,1,$3,0,'{"correct":["legacy-0"]}',$4,gen_random_uuid(),'x')`, c, qid, marshal(q), actor)
	exec("INSERT INTO exams(center,id,author_id,content,scoring,published_at,opens_at,closes_at,timezone) VALUES($1,$2,$3,$4,'{}',now(),now()-interval '1 hour',now()+interval '1 hour','Asia/Tehran')", c, exam, actor, marshal(exams.Content{Title: "مقایسه", Rules: &exams.Rules{ResultMode: "manual"}}))
	exec(`INSERT INTO exam_questions(center,exam_id,position,question_id,question_version,content,answer_key,structured_key) VALUES($1,$2,0,$3,1,$4,0,'{"correct":["legacy-0"]}')`, c, exam, qid, marshal(q))
	var firstAttempt, firstSheet string
	var firstLearner int64
	for n := 0; n < 26; n++ {
		var learner int64
		if e = db.QueryRow("INSERT INTO accounts(username,display_name,password_hash) VALUES($1,'PRIVATE COHORT','unused') RETURNING id", uid()).Scan(&learner); e != nil {
			t.Fatal(e)
		}
		attempt := uid()
		snapshots := []exams.Question{q}
		if n == 24 {
			snapshots[0].Version = 2
		}
		exec("INSERT INTO exam_attempts(center,id,exam_id,account_id,number,start_request,questions,due_at,submitted_at,receipt,reason,digest) VALUES($1,$2,$3,$4,1,gen_random_uuid(),$5,now()+interval '1 hour',now(),gen_random_uuid(),'manual','fixture')", c, attempt, exam, learner, marshal(snapshots))
		memberships := []frozenGroup{}
		switch {
		case n < 10:
			memberships = []frozenGroup{{groupA, "الف تاریخی"}}
			if n < 2 {
				memberships = append(memberships, frozenGroup{groupB, "ب تاریخی"})
			}
		case n < 20:
			memberships = []frozenGroup{{groupB, "ب تاریخی"}}
		case n == 21:
			memberships = []frozenGroup{{groupA, "نام تازه"}}
		case n == 23 || n == 24:
			memberships = []frozenGroup{{groupA, "الف تاریخی"}}
		case n == 25:
			memberships = []frozenGroup{{uid(), "الف تاریخی"}}
		}
		if n != 22 {
			exec("INSERT INTO exam_attempt_group_snapshots(center,attempt_id,groups) VALUES($1,$2,$3)", c, attempt, marshal(memberships))
		}
		var sheet string
		if e = db.QueryRow("SELECT id FROM marking_sheets WHERE center=$1 AND attempt_id=$2", c, attempt).Scan(&sheet); e != nil {
			t.Fatal(e)
		}
		if n == 0 {
			firstAttempt, firstSheet, firstLearner = attempt, sheet, learner
		}
		if n == 23 {
			continue
		}
		score := 50
		if n < 10 {
			score = 20 + 10*(n%2)
		} else if n < 20 {
			score = -10
		}
		total := score
		exec("INSERT INTO marking_releases(center,sheet_id,version,revision,payload) VALUES($1,$2,1,1,$3)", c, sheet, marshal(Report{Score100: &total, Points100: 100, Rows: []ResultRow{{QuestionID: qid, Points100: 100, Score100: &score, Feedback: "PRIVATE FEEDBACK"}}}))
	}
	exec("INSERT INTO exam_attempts(center,exam_id,account_id,number,start_request,questions,due_at) VALUES($1,$2,$3,2,gen_random_uuid(),'[]',now()+interval '1 hour')", c, exam, firstLearner)
	s := Store{db}
	v, e := s.GroupComparison(ctx, hash[:], c, exam, 0, 1)
	if e != nil {
		t.Fatal(e)
	}
	if v.Submitted != 26 || v.Snapshotted != 25 || v.Unknown != 1 || v.Overlapping != 2 || v.Total != 5 {
		t.Fatalf("coverage %+v", v)
	}
	find := func(id string) ComparisonGroup {
		t.Helper()
		for _, g := range v.Items {
			if g.ID == id {
				return g
			}
		}
		t.Fatal("missing group", id)
		return ComparisonGroup{}
	}
	a := find(comparisonGroupID(frozenGroup{groupA, "الف تاریخی"}))
	if a.Participants != 12 || a.Released != 10 || a.Pending != 2 || a.MeanPercent == nil || *a.MeanPercent != 25 || a.StdDevPercent == nil || math.Abs(*a.StdDevPercent-math.Sqrt(250.0/9)) > 1e-10 || a.Variant == 0 {
		t.Fatalf("historical A %+v", a)
	}
	b := find(comparisonGroupID(frozenGroup{groupB, "ب تاریخی"}))
	if b.Participants != 12 || b.Released != 12 || b.MeanPercent == nil || math.Abs(*b.MeanPercent-(-50.0/12)) > 1e-10 {
		t.Fatalf("overlap B %+v", b)
	}
	empty := find(comparisonGroupID(frozenGroup{}))
	if !empty.Ungrouped || empty.Participants != 1 || empty.MeanPercent != nil {
		t.Fatal("known empty is not unknown", empty)
	}
	renamed := find(comparisonGroupID(frozenGroup{groupA, "نام تازه"}))
	if renamed.Participants != 1 || renamed.MeanPercent != nil {
		t.Fatal(renamed)
	}
	raw := marshal(v)
	for _, secret := range []string{"PRIVATE", "accountId", "attemptId", "feedback", "correct", "legacy-0"} {
		if strings.Contains(raw, secret) {
			t.Fatal("private comparison leak", secret)
		}
	}
	// Creating current memberships must not change old evidence or unknown data.
	exec("INSERT INTO center_policies(center) VALUES($1)", c)
	exec("INSERT INTO candidate_groups(center,id,title) VALUES($1,$2,'عنوان فعلی')", c, groupA)
	exec("INSERT INTO memberships(account_id,center,role) VALUES($1,$2,'student') ON CONFLICT DO NOTHING", firstLearner, c)
	exec("INSERT INTO candidate_group_members VALUES($1,$2,$3)", c, groupA, firstLearner)
	again, e := s.GroupComparison(ctx, hash[:], c, exam, 0, 1)
	if e != nil || marshal(again) != raw {
		t.Fatal("live membership changed historical comparison", e)
	}
	if _, err := db.Exec("UPDATE exam_attempt_group_snapshots SET groups='[]' WHERE center=$1 AND attempt_id=$2", c, firstAttempt); err == nil {
		t.Fatal("snapshot changed")
	}
	if _, err := db.Exec("DELETE FROM exam_attempt_group_snapshots WHERE center=$1 AND attempt_id=$2", c, firstAttempt); err == nil {
		t.Fatal("snapshot removed")
	}
	if _, e = s.GroupComparison(ctx, hash[:], c, exam, 99, 1); !errors.Is(e, Invalid) {
		t.Fatal("invalid key", e)
	}
	page, e := s.GroupComparison(ctx, hash[:], c, exam, 0, 99999)
	if e != nil || page.Page != 1 || page.Submitted != 26 {
		t.Fatal("page clamp", page, e)
	}
	batch := uid()
	exec("INSERT INTO marking_regrade_batches(center,id,exam_id,actor_id,request_id,base_version,fingerprint,roster_hash,reason,changes,preview,expires_at) VALUES($1,$2,$3,$4,gen_random_uuid(),0,'x','x','test','[]','{}',now()+interval '1 hour')", c, batch, exam, actor)
	exec("INSERT INTO marking_key_versions(center,exam_id,version,batch_id,overrides) VALUES($1,$2,1,$3,'{}')", c, exam, batch)
	current, e := s.GroupComparison(ctx, hash[:], c, exam, -1, 1)
	if e != nil {
		t.Fatal(e)
	}
	for _, g := range current.Items {
		if g.Released != 0 || g.MeanPercent != nil {
			t.Fatal("keys mixed", g)
		}
	}
	score := 90
	exec("INSERT INTO marking_releases(center,sheet_id,version,revision,payload) VALUES($1,$2,2,2,$3)", c, firstSheet, marshal(Report{KeyVersion: 1, Score100: &score, Points100: 100, Rows: []ResultRow{{QuestionID: qid, Points100: 100, Score100: &score}}}))
	current, e = s.GroupComparison(ctx, hash[:], c, exam, 1, 1)
	if e != nil {
		t.Fatal(e)
	}
	for _, g := range current.Items {
		if g.MeanPercent != nil {
			t.Fatal("small key sample has mean", g)
		}
	}
	old, e := s.GroupComparison(ctx, hash[:], c, exam, 0, 1)
	if e != nil || marshal(old.Items) != marshal(v.Items) || old.Unknown != v.Unknown || old.Snapshotted != v.Snapshotted {
		t.Fatal("historic key changed", e)
	}
	exec("UPDATE exam_attempts SET submitted_at=clock_timestamp()+interval '1 second',receipt=gen_random_uuid(),reason='manual',digest='latest-unknown' WHERE center=$1 AND exam_id=$2 AND account_id=$3 AND number=2", c, exam, firstLearner)
	newest, e := s.GroupComparison(ctx, hash[:], c, exam, 0, 1)
	if e != nil || newest.Unknown != 2 || newest.Overlapping != 1 {
		t.Fatal("latest unknown attempt must not borrow earlier group", newest, e)
	}
	for _, g := range newest.Items {
		if g.ID == comparisonGroupID(frozenGroup{groupA, "الف تاریخی"}) && (g.Released != 9 || g.MeanPercent != nil) {
			t.Fatal("group minimum after latest attempt", g)
		}
	}
	exec("UPDATE memberships SET grants='{}' WHERE center=$1 AND account_id=$2", c, actor)
	if _, e = s.GroupComparison(ctx, hash[:], c, exam, 0, 1); !errors.Is(e, access.Denied) {
		t.Fatal("revocation", e)
	}
}
func TestFrozenGroupsRejectUnknownAndDuplicates(t *testing.T) {
	for _, raw := range []string{"null", `{}`, `[{"id":"bad","title":"x"}]`} {
		if _, ok := readFrozenGroups([]byte(raw)); ok {
			t.Fatal(raw)
		}
	}
	if g, ok := readFrozenGroups([]byte(`[]`)); !ok || len(g) != 0 {
		t.Fatal("empty membership is known")
	}
	if _, ok := readFrozenGroups([]byte(`[{"id":"11111111-1111-1111-1111-111111111111","title":"x"},{"id":"11111111-1111-1111-1111-111111111111","title":"y"}]`)); ok {
		t.Fatal("duplicate group identity")
	}
}
