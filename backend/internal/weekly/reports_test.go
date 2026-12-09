package weekly

import (
	"arezo/internal/access"
	"arezo/internal/reports"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"errors"
	"reflect"
	"strings"
	"testing"
	"time"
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
	// Keep report fixtures independent of dated sessions created by other scenarios.
	user += "-reports"
	if err := db.QueryRow("INSERT INTO accounts(username,display_name,password_hash) VALUES($1,$1,'unused') RETURNING id", user).Scan(&account); err != nil {
		t.Fatal(err)
	}
	exec("INSERT INTO memberships(account_id,center,role) VALUES($1,$2,'student')", account, c)
	hash := sha256.Sum256([]byte(user))
	student = hash[:]
	exec("INSERT INTO sessions(token_hash,account_id,center,expires_at) VALUES($1,$2,$3,now()+interval '1 hour')", student, account, c)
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
	// Aggregates must preserve person/session distinctions and current teacher scope.
	oq := reports.OverviewQuery{StartsOn: from, EndsOn: to, Search: user, Page: 1}
	for _, h := range [][]byte{admin, teacher} {
		v, err := r.Overview(ctx, h, c, oq, false)
		if err != nil || v.Students != 1 || v.Sessions != 8 || v.Rows.Total != 1 || v.Summary.Total != 8 || v.AbsentStudents != 1 || v.LateStudents != 1 || v.PendingStudents != 1 {
			t.Fatal("attendance overview semantics", v, err)
		}
		if !reflect.DeepEqual(v.Summary, v.Rows.Items[0].Summary) {
			t.Fatal("overview differs from student", v)
		}
	}
	if _, err := r.Overview(ctx, student, c, oq, false); !errors.Is(err, access.Denied) {
		t.Fatal("student accessed staff overview", err)
	}
	for _, kind := range []string{"years", "classes", "courses"} {
		pickerQuery := oq
		pickerQuery.Search = ""
		options, err := r.OverviewOptions(ctx, teacher, c, kind, pickerQuery)
		if err != nil || options.Total != 1 {
			t.Fatal("overview picker", kind, options, err)
		}
	}
	for _, focus := range []string{"absent", "late", "pending"} {
		filtered := oq
		filtered.Focus = focus
		v, err := r.Overview(ctx, admin, c, filtered, true)
		if err != nil || len(v.Rows.Items) != 1 || v.Summary.Total != 8 {
			t.Fatal("overview focus/export", v, err)
		}
	}
	var year, class, offering string
	if err := db.QueryRow("SELECT year_id,class_id,offering_id FROM calendar_published_sessions WHERE center=$1 AND id=$2", c, source).Scan(&year, &class, &offering); err != nil {
		t.Fatal(err)
	}
	selected := oq
	selected.YearID, selected.ClassID, selected.OfferingID = year, class, offering
	selectedReport, err := r.Overview(ctx, teacher, c, selected, false)
	if err != nil || selectedReport.Summary.Total != 8 || selectedReport.Labels.Year == "" || selectedReport.Labels.Class == "" || selectedReport.Labels.Offering == "" {
		t.Fatal("educational filters/print labels", selectedReport, err)
	}
	selected.YearID = "00000000-0000-0000-0000-000000000001"
	selectedReport, err = r.Overview(ctx, teacher, c, selected, false)
	if err != nil || selectedReport.Rows.Total != 0 || selectedReport.Labels.Offering != "" {
		t.Fatal("incompatible filter exposed data/labels", selectedReport, err)
	}
	// Weekly sums cover exactly the authorized interval, including empty weeks.
	trendQuery := q
	d, _ := time.Parse("2006-01-02", from)
	trendQuery.StartsOn = d.AddDate(0, 0, -21).Format("2006-01-02")
	trend, err := r.Attendance(ctx, student, c, user, false, trendQuery)
	if err != nil || len(trend.Weeks) < 4 {
		t.Fatal("weekly trend", trend, err)
	}
	count, emptyWeeks := 0, 0
	for _, week := range trend.Weeks {
		count += week.Summary.Total
		if week.Summary.Total == 0 {
			emptyWeeks++
			if week.Summary.PresencePercent != nil {
				t.Fatal("empty week invented percentage", week)
			}
		}
	}
	if count != trend.Summary.Total || emptyWeeks == 0 || trend.Weeks[0].StartsOn != trendQuery.StartsOn || trend.Weeks[len(trend.Weeks)-1].EndsOn != trendQuery.EndsOn {
		t.Fatal("weekly bounds/totals", trend)
	}
	trendQuery.Status = "absent"
	filteredTrend, err := r.Attendance(ctx, student, c, user, false, trendQuery)
	if err != nil || !reflect.DeepEqual(filteredTrend.Weeks, trend.Weeks) {
		t.Fatal("row filter changed trend", err)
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
	// More than one staff page: one session may have many students.
	exec(`WITH added AS (INSERT INTO accounts(username,display_name,password_hash) SELECT $3||'-'||n,$3||'-'||n,'unused' FROM generate_series(1,22) n RETURNING id), members AS (INSERT INTO memberships(account_id,center,role) SELECT id,$1,'student' FROM added RETURNING account_id) INSERT INTO calendar_published_students SELECT $1,$2,account_id FROM members`, c, source, user)
	overview, err := r.Overview(ctx, admin, c, oq, false)
	if err != nil || overview.Students != 23 || overview.Sessions != 38 || overview.Summary.Total != 60 || overview.Rows.Total != 23 || len(overview.Rows.Items) != 20 {
		t.Fatal("overview distinct population/pagination", overview, err)
	}
	second := oq
	second.Page = 2
	overviewPage, err := r.Overview(ctx, admin, c, second, false)
	if err != nil || len(overviewPage.Rows.Items) != 3 || !reflect.DeepEqual(overviewPage.Summary, overview.Summary) {
		t.Fatal("overview page changed summary", overviewPage, err)
	}
	allPeople, err := r.Overview(ctx, admin, c, second, true)
	if err != nil || len(allPeople.Rows.Items) != 23 {
		t.Fatal("overview export truncated to page", allPeople, err)
	}
	exec("UPDATE memberships SET role='deputy',grants=ARRAY['reports.assigned'] WHERE center=$1 AND account_id=(SELECT account_id FROM sessions WHERE token_hash=$2)", c, teacher)
	if _, err = r.Overview(ctx, teacher, c, oq, true); !errors.Is(err, access.Denied) {
		t.Fatal("teacher exported without grant", err)
	}
	// Future schedules must be withdrawn before changing an instructor assignment.
	exec("UPDATE calendar_published_sessions SET state='cancelled' WHERE center=$1 AND state='scheduled' AND starts_at>now()", c)
	exec("UPDATE calendar_reservations SET released_at=now() WHERE center=$1 AND released_at IS NULL", c)
	// Removing a current assignment immediately removes teacher report scope.
	exec("DELETE FROM education_offering_instructors WHERE center=$1", c)
	emptyOverview, err := r.Overview(ctx, teacher, c, oq, false)
	if err != nil || emptyOverview.Rows.Total != 0 || emptyOverview.Summary.Total != 0 {
		t.Fatal("revoked teacher assignment retained report", emptyOverview, err)
	}
	bulk(5001)
	q.Status = ""
	if _, e = r.Export(ctx, student, c, user, false, q); !errors.Is(e, reports.Limit) {
		t.Fatal("export silently truncated", e)
	}
}
