package weekly

import (
	"arezo/internal/reports"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"strings"
	"testing"
)

// Legacy published snapshots exercise report projections without bypassing a
// real classroom's time-dependent attendance commands or touching local data.
func testAttendanceReports(t *testing.T, db *sql.DB, c, pub string, admin, teacher, student []byte) {
	t.Helper()
	ctx := context.Background()
	exec := func(q string, args ...any) {
		t.Helper()
		if _, e := db.Exec(q, args...); e != nil {
			t.Fatal(e)
		}
	}
	exec("UPDATE memberships SET grants=grants||ARRAY['reports.view','reports.export'] WHERE center=$1 AND account_id=(SELECT account_id FROM sessions WHERE token_hash=$2)", c, admin)
	var account int64
	var user, today, from, to string
	if e := db.QueryRow("SELECT a.id,a.username,(now() AT TIME ZONE c.timezone)::date::text,((now() AT TIME ZONE c.timezone)::date-2)::text,((now() AT TIME ZONE c.timezone)::date+2)::text FROM accounts a JOIN sessions se ON se.account_id=a.id JOIN centers c ON c.slug=se.center WHERE se.token_hash=$1", student).Scan(&account, &user, &today, &from, &to); e != nil {
		t.Fatal(e)
	}
	clone := func(status string) string {
		t.Helper()
		var id string
		state := "scheduled"
		days := -1
		if status == "cancelled" {
			state = "cancelled"
		}
		if status == "upcoming" {
			days = 1
		}
		e := db.QueryRow(`INSERT INTO calendar_published_sessions(center,publication_id,year_id,entry_id,offering_id,class_id,space_id,session_date,start_minute,end_minute,teaching_minutes,starts_at,ends_at,lesson_kind,snapshot,state) SELECT s.center,s.publication_id,s.year_id,gen_random_uuid(),s.offering_id,s.class_id,s.space_id,$3::date+$4::int,480,540,60,($3::date+$4::int+time '08:00') AT TIME ZONE 'Asia/Tehran',($3::date+$4::int+time '09:00') AT TIME ZONE 'Asia/Tehran',s.lesson_kind,s.snapshot,$5 FROM calendar_published_sessions s WHERE s.center=$1 AND s.publication_id=$2 LIMIT 1 RETURNING id`, c, pub, today, days, state).Scan(&id)
		if e != nil {
			t.Fatal(e)
		}
		exec("INSERT INTO calendar_published_students VALUES($1,$2,$3)", c, id, account)
		if status == "cancelled" || status == "upcoming" {
			return id
		}
		reg, outcome, mark, late := "finalized", "held", status, 0
		if status == "not_held" {
			outcome = "not_held"
			mark = "unmarked"
		}
		if status == "pending" {
			reg = "draft"
			outcome = ""
			mark = "absent"
		}
		if status == "late" {
			late = 7
		}
		exec("INSERT INTO attendance_registers(center,session_id,state,outcome) VALUES($1,$2,$3,$4)", c, id, reg, outcome)
		exec("INSERT INTO attendance_marks(center,session_id,account_id,student_name,status,late_minutes,note) VALUES($1,$2,$3,$4,$5,$6,'PRIVATE STAFF NOTE')", c, id, account, user, mark, late)
		return id
	}
	source := ""
	for _, status := range []string{"present", "absent", "late", "excused", "pending", "not_held", "cancelled", "upcoming"} {
		id := clone(status)
		if status == "present" {
			source = id
		}
	}
	r := reports.Service{Repository: reports.Postgres{DB: db}}
	q := reports.Query{StartsOn: from, EndsOn: to, Page: 1}
	for _, h := range [][]byte{admin, teacher, student} {
		v, e := r.Attendance(ctx, h, c, user, false, q)
		if e != nil || v.Rows.Total != 8 || v.Summary.Present != 1 || v.Summary.Absent != 1 || v.Summary.Late != 1 || v.Summary.Excused != 1 || v.Summary.Pending != 1 || v.Summary.Upcoming != 1 || v.Summary.Cancelled != 1 || v.Summary.NotHeld != 1 || v.Summary.LateMinutes != 7 || v.Summary.MarkedMinutes != 240 || v.Summary.PresencePercent == nil || *v.Summary.PresencePercent != 5000 {
			t.Fatal("attendance semantics", v, e)
		}
		raw, _ := json.Marshal(v)
		if strings.Contains(string(raw), "PRIVATE STAFF NOTE") {
			t.Fatal("staff note leaked")
		}
	}
	bulk := func(count int) {
		exec(`WITH added AS(INSERT INTO calendar_published_sessions(center,publication_id,year_id,entry_id,offering_id,class_id,space_id,session_date,start_minute,end_minute,teaching_minutes,starts_at,ends_at,lesson_kind,snapshot,state) SELECT s.center,s.publication_id,s.year_id,gen_random_uuid(),s.offering_id,s.class_id,s.space_id,s.session_date,s.start_minute,s.end_minute,s.teaching_minutes,s.starts_at,s.ends_at,s.lesson_kind,s.snapshot,'scheduled' FROM calendar_published_sessions s CROSS JOIN generate_series(1,$4::int) WHERE s.center=$1 AND s.id=$2 RETURNING center,id) INSERT INTO calendar_published_students SELECT center,id,$3 FROM added`, c, source, account, count)
	}
	bulk(30)
	v, e := r.Attendance(ctx, student, c, user, false, q)
	if e != nil || v.Rows.Total != 38 || len(v.Rows.Items) != 30 || v.Summary.Total != 38 {
		t.Fatal("pagination summary", v, e)
	}
	q.Page = 2
	v, e = r.Attendance(ctx, student, c, user, false, q)
	if e != nil || len(v.Rows.Items) != 8 || v.Summary.Total != 38 {
		t.Fatal(v, e)
	}
	q.Section = "attendance"
	out, e := r.Export(ctx, student, c, user, false, q)
	if e != nil || len(out.Attendance.Rows.Items) != 38 {
		t.Fatal("complete export", out, e)
	}
	q.Status = "absent"
	v, e = r.Attendance(ctx, student, c, user, false, q)
	if e != nil || v.Rows.Total != 1 || v.Summary.Absent != 1 || v.Summary.Total != 38 {
		t.Fatal("filtered summary", v, e)
	}
	bulk(5001)
	q.Status = ""
	if _, e = r.Export(ctx, student, c, user, false, q); !errors.Is(e, reports.Limit) {
		t.Fatal("export silently truncated", e)
	}
}
