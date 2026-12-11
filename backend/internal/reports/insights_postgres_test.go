package reports

import (
	"arezo/internal/access"
	"arezo/migrations"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"errors"
	_ "github.com/lib/pq"
	"os"
	"testing"
)

func TestInsightsPostgresFrozenScoresDatedClassAndAccess(t *testing.T) {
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
	c := "insights-" + uid()
	exec("INSERT INTO centers(slug,title,description,position) VALUES($1,'تحلیل','',99)", c)
	defer db.Exec("UPDATE exams SET deleted_at=now() WHERE center=$1", c)
	name := uid()
	var actor int64
	if e = db.QueryRow("INSERT INTO accounts(username,display_name,password_hash) VALUES($1,'عامل','unused') RETURNING id", name).Scan(&actor); e != nil {
		t.Fatal(e)
	}
	hash := sha256.Sum256([]byte(name))
	exec("INSERT INTO memberships(account_id,center,role,grants) VALUES($1,$2,'teacher','{reports.view,questions.analyze}')", actor, c)
	exec("INSERT INTO sessions VALUES($1,$2,$3,now()+interval '1 hour')", hash[:], actor, c)
	year, grade, track, k, exam, qid := uid(), uid(), uid(), uid(), uid(), uid()
	exec("INSERT INTO education_years(center,id,title,starts_on,ends_on,unit_minutes) VALUES($1,$2,'سال','2026-01-01','2026-12-31',45)", c, year)
	exec("INSERT INTO education_catalog(center,id,kind,code,title) VALUES($1,$2,'grade','g','پایه'),($1,$3,'track','t','رشته')", c, grade, track)
	exec("INSERT INTO education_classes(center,id,year_id,track_id,grade_id,code,title,capacity) VALUES($1,$2,$3,$4,$5,'k','کلاس',100)", c, k, year, track, grade)
	exec("INSERT INTO questions(center,id,author_id,current_version) VALUES($1,$2,$3,1)", c, qid, actor)
	content := raw(map[string]any{"id": qid, "version": 1, "points100": 200, "prompt": "صورت", "kind": "single_choice", "formatVersion": 1, "body": map[string]any{"options": []any{map[string]any{"id": "a", "text": "الف"}, map[string]any{"id": "b", "text": "ب"}}}})
	exec("INSERT INTO question_versions(center,question_id,version,content,answer_key,structured_key,actor_id,request_id,fingerprint) VALUES($1,$2,1,$3,0,'{\"correct\":[\"a\"]}',$4,gen_random_uuid(),'x')", c, qid, content, actor)
	exec("INSERT INTO exams(center,id,author_id,content,scoring,published_at,opens_at,closes_at,timezone) VALUES($1,$2,$3,'{\"title\":\"آزمون\"}','{}',now(),now(),now()+interval '1 hour','Asia/Tehran')", c, exam, actor)
	exec("INSERT INTO exam_questions(center,exam_id,position,question_id,question_version,content,answer_key,structured_key) VALUES($1,$2,0,$3,1,$4,0,'{\"correct\":[\"a\"]}')", c, exam, qid, content)
	var firstID int64
	var firstUser string
	for n := 0; n < 12; n++ {
		username := uid()
		var account int64
		if e = db.QueryRow("INSERT INTO accounts(username,display_name,password_hash) VALUES($1,'هنرجو','unused') RETURNING id", username).Scan(&account); e != nil {
			t.Fatal(e)
		}
		exec("INSERT INTO memberships(account_id,center,role) VALUES($1,$2,'student')", account, c)
		if n == 0 {
			firstID = account
			firstUser = username
		}
		if n < 11 {
			en := uid()
			exec("INSERT INTO student_enrollments(center,id,year_id,account_id,track_id,grade_id,starts_on,ends_on) VALUES($1,$2,$3,$4,$5,$6,'2026-01-01','2026-12-31')", c, en, year, account, track, grade)
			exec("INSERT INTO student_class_memberships(center,year_id,enrollment_id,class_id,starts_on,ends_on) VALUES($1,$2,$3,$4,'2026-01-01','2026-12-31')", c, year, en, k)
		}
		version := 1
		if n == 11 {
			version = 2
		}
		attempt := uid()
		var snapshotQuestion map[string]any
		json.Unmarshal([]byte(content), &snapshotQuestion)
		snapshotQuestion["version"] = version
		snapshot := raw([]any{snapshotQuestion})
		exec("INSERT INTO exam_attempts(center,id,exam_id,account_id,number,start_request,questions,due_at,submitted_at,receipt,reason,digest) VALUES($1,$2,$3,$4,1,gen_random_uuid(),$5,now(),'2026-12-11T12:00:00+03:30',gen_random_uuid(),'manual','fixture')", c, attempt, exam, account, snapshot)
		if n == 9 {
			continue
		}
		score := 200
		if n == 10 {
			score = -100
		}
		payload := raw(map[string]any{"score100": score, "points100": 200, "pending": 0, "keyVersion": 0, "rows": []any{map[string]any{"questionId": qid, "score100": score, "points100": 200}}})
		exec("INSERT INTO marking_releases(center,sheet_id,version,revision,payload) SELECT center,id,1,1,$3 FROM marking_sheets WHERE center=$1 AND attempt_id=$2", c, attempt, payload)
	}
	s := Service{Repository: Postgres{DB: db}}
	q := InsightQuery{Source: "exams", StartsOn: "2026-12-11", EndsOn: "2026-12-11"}
	v, e := s.Insights(ctx, hash[:], c, q)
	if e != nil {
		t.Fatal(e)
	}
	if v.Total != 12 || v.Scored != 10 || v.Pending != 2 || v.Unclassified != 1 || v.Mean == nil || *v.Mean != 85 {
		t.Fatalf("aggregate %+v", v)
	}
	q.ClassID = k
	v, e = s.Insights(ctx, hash[:], c, q)
	if e != nil || v.Total != 11 || v.Scored != 10 || v.Unclassified != 0 {
		t.Fatalf("class %+v %v", v, e)
	}
	q.ClassID = ""
	q.Student = firstUser
	v, e = s.Insights(ctx, hash[:], c, q)
	if e != nil || v.Total != 1 || v.Mean == nil || *v.Mean != 100 {
		t.Fatalf("personal %+v %v", v, e)
	}
	exec("INSERT INTO exam_attempts(center,exam_id,account_id,number,start_request,questions,due_at,submitted_at,receipt,reason,digest) VALUES($1,$2,$3,2,gen_random_uuid(),$4,now(),'2026-12-12T12:00:00+03:30',gen_random_uuid(),'manual','fixture')", c, exam, firstID, raw([]json.RawMessage{json.RawMessage(content)}))
	v, e = s.Insights(ctx, hash[:], c, q)
	if e != nil || v.Total != 0 {
		t.Fatalf("old attempt resurrected %+v %v", v, e)
	}
	q.Student = ""
	q.Source = "learning"
	v, e = s.Insights(ctx, hash[:], c, q)
	if e != nil || v.Total != 0 {
		t.Fatalf("empty learning %+v %v", v, e)
	}
	exec("UPDATE memberships SET grants='{reports.assigned}' WHERE account_id=$1 AND center=$2", actor, c)
	q.Source = "exams"
	if _, e = s.Insights(ctx, hash[:], c, q); !errors.Is(e, access.Denied) {
		t.Fatalf("assigned teacher saw exams: %v", e)
	}
	q.Source = "learning"
	if v, e = s.Insights(ctx, hash[:], c, q); e != nil || !v.AssignedOnly {
		t.Fatalf("assigned scope %+v %v", v, e)
	}
	exec("UPDATE memberships SET active=false WHERE account_id=$1 AND center=$2", actor, c)
	if _, e = s.Insights(ctx, hash[:], c, q); !errors.Is(e, access.Denied) {
		t.Fatalf("revoked access: %v", e)
	}
}
