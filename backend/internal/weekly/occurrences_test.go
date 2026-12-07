package weekly

import (
	"arezo/internal/access"
	"arezo/internal/calendar"
	"arezo/internal/timetable"
	"arezo/migrations"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"strings"
	"testing"
	"time"
)

func TestDatedOccurrencePreview(t *testing.T) {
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
	c := "weekly-" + uid()
	exec("INSERT INTO centers(slug,title,description,position) VALUES($1,'جلسات','',99)", c)
	users := []string{c + "-admin", c + "-viewer", c + "-teacher", c + "-student"}
	for i, user := range users {
		role := "teacher"
		if i == 3 {
			role = "student"
		}
		exec("INSERT INTO accounts(username,display_name,password_hash) VALUES($1,$1,'unused')", user)
		exec("INSERT INTO memberships(account_id,center,role) SELECT id,$2,$3 FROM accounts WHERE username=$1", user, c, role)
	}
	exec("UPDATE memberships SET grants=ARRAY['calendar.weekly.manage','calendar.weekly.delete'] WHERE center=$1 AND account_id=(SELECT id FROM accounts WHERE username=$2)", c, users[0])
	exec("UPDATE memberships SET grants=ARRAY['calendar.weekly.view'] WHERE center=$1 AND account_id=(SELECT id FROM accounts WHERE username=$2)", c, users[1])
	session := func(user string) []byte {
		h := sha256.Sum256([]byte(uid()))
		exec("INSERT INTO sessions(token_hash,account_id,center,expires_at) SELECT $1,id,$2,now()+interval '1 hour' FROM accounts WHERE username=$3", h[:], c, user)
		return h[:]
	}
	h, vh, sh := session(users[0]), session(users[1]), session(users[3])
	s := Service{Repository: Postgres{db}}
	year, track, grade, course, cl, period, kind, room, off, instructor, equipment := uid(), uid(), uid(), uid(), uid(), uid(), uid(), uid(), uid(), uid(), uid()
	exec("INSERT INTO education_years(center,id,title,starts_on,ends_on,unit_minutes) VALUES($1,$2,'سال جلسه','2080-01-01','2080-12-31',60)", c, year)
	exec("INSERT INTO education_catalog(center,id,kind,code,title) VALUES($1,$2,'track','t','رشته'),($1,$3,'grade','g','پایه')", c, track, grade)
	exec("INSERT INTO education_catalog(center,id,kind,code,title,track_id) VALUES($1,$2,'course','d','درس',$3)", c, course, track)
	exec("INSERT INTO education_periods(center,id,year_id,title,starts_on,ends_on) VALUES($1,$2,$3,'دوره','2080-01-01','2080-12-31')", c, period, year)
	exec("INSERT INTO education_classes(center,id,year_id,track_id,grade_id,code,title,capacity) VALUES($1,$2,$3,$4,$5,'a','کلاس',20)", c, cl, year, track, grade)
	exec("INSERT INTO education_resource_definitions(center,id,kind,code,title) VALUES($1,$2,'space-type','r','نوع'),($1,$3,'equipment','e','تجهیز')", c, kind, equipment)
	exec("INSERT INTO education_spaces(center,id,kind_id,code,title,capacity) VALUES($1,$2,$3,'r','کارگاه',20)", c, room, kind)
	exec("INSERT INTO education_space_equipment(center,space_id,equipment_id,quantity) VALUES($1,$2,$3,20)", c, room, equipment)
	exec("INSERT INTO education_offerings(center,id,year_id,period_id,class_id,course_id,title,capacity,theory_minutes,practical_minutes,session_minutes,space_kind_id,preferred_space_id) VALUES($1,$2,$3,$4,$5,$6,'ارائه جلسه',20,1200,600,ARRAY[60,120],$7,$8)", c, off, year, period, cl, course, kind, room)
	exec("INSERT INTO education_offering_equipment(center,offering_id,equipment_id,quantity) VALUES($1,$2,$3,20)", c, off, equipment)
	availability := []map[string]int{}
	for day := 0; day < 7; day++ {
		availability = append(availability, map[string]int{"day": day, "start": 480, "end": 1080})
	}
	raw, _ := json.Marshal(availability)
	exec("INSERT INTO education_instructors(center,id,year_id,account_id,daily_minutes,weekly_minutes,availability) SELECT $1,$2,$3,id,120,240,$4 FROM accounts WHERE username=$5", c, instructor, year, string(raw), users[2])
	exec("INSERT INTO education_instructor_courses(center,instructor_id,course_id) VALUES($1,$2,$3)", c, instructor, course)
	exec("INSERT INTO education_offering_instructors VALUES($1,$2,$3,$4)", c, off, year, instructor)
	shift, sat, sun, mon, brk, second := uid(), uid(), uid(), uid(), uid(), uid()
	bells := timetable.Service{Repository: timetable.Postgres{DB: db}}
	exec("UPDATE memberships SET grants=array_append(grants,'calendar.bells.manage') WHERE center=$1 AND account_id=(SELECT id FROM accounts WHERE username=$2)", c, users[0])
	pattern, e := bells.Save(ctx, h, c, "", timetable.Command{RequestID: uid(), Reason: "تعریف زنگ", Value: timetable.Input{YearID: year, PeriodID: period, Title: "ساعت‌بندی", StartsOn: "2080-01-01", EndsOn: "2080-12-31", Active: true, Shifts: []timetable.Shift{{ID: shift, Title: "صبح"}}, Slots: []timetable.Slot{{ID: sat, ShiftID: shift, Weekday: 6, Title: "اول", Kind: "teaching", StartMinute: 480, EndMinute: 540}, {ID: brk, ShiftID: shift, Weekday: 6, Title: "استراحت", Kind: "break", StartMinute: 540, EndMinute: 555}, {ID: second, ShiftID: shift, Weekday: 6, Title: "دوم", Kind: "teaching", StartMinute: 555, EndMinute: 615}, {ID: sun, ShiftID: shift, Weekday: 0, Title: "اول", Kind: "teaching", StartMinute: 480, EndMinute: 540}, {ID: mon, ShiftID: shift, Weekday: 1, Title: "اول", Kind: "teaching", StartMinute: 480, EndMinute: 540}}}})
	if e != nil {
		t.Fatal(e)
	}
	first := time.Date(2080, 1, 1, 0, 0, 0, 0, time.UTC)
	for first.Weekday() != time.Saturday {
		first = first.AddDate(0, 0, 1)
	}
	start := first.Format("2006-01-02")
	secondDate := first.AddDate(0, 0, 7).Format("2006-01-02")
	third := first.AddDate(0, 0, 14).Format("2006-01-02")
	v := Input{YearID: year, PatternID: pattern.ID, Title: "تولید جلسات", ClassIDs: []string{cl}, Goals: []Goal{}, Entries: []Entry{{ID: uid(), ClassID: cl, OfferingID: off, SpaceID: room, SlotIDs: []string{sat, second}, InstructorIDs: []string{instructor}, LessonKind: "theory"}}, Active: true}
	saved, e := s.Save(ctx, h, c, "", Command{RequestID: uid(), Reason: "ثبت", Value: v})
	if e != nil {
		t.Fatal(e)
	}
	id := saved.Record.ID
	exec("UPDATE memberships SET grants=array_append(grants,'calendar.constraints.manage') WHERE center=$1 AND account_id=(SELECT id FROM accounts WHERE username=$2)", c, users[0])
	cal := calendar.Service{Repository: calendar.Postgres{DB: db}}
	_, e = cal.Save(ctx, h, c, "", calendar.Command{RequestID: uid(), Value: calendar.Input{YearID: year, Title: "تعطیل کامل", Scope: "center", StartsOn: third, EndsOn: third, StartMinute: 0, EndMinute: 1440, Reason: "تعطیل", Active: true}})
	if e != nil {
		t.Fatal(e)
	}
	overrides := fmt.Sprintf(`[{"date":%q,"reason":"عدم حضور","ranges":[]}]`, secondDate)
	exec("UPDATE education_instructors SET exceptions=$3 WHERE center=$1 AND id=$2", c, instructor, overrides)
	q := PreviewQuery{ExpectedRevision: 1, StartsOn: start, EndsOn: third, Page: 1}
	p, e := s.Preview(ctx, h, c, id, q)
	if e != nil {
		t.Fatal(e)
	}
	if p.Total != 3 || p.Skipped != 1 || p.TeachingMinutes != 240 || len(p.Items) != 3 {
		t.Fatal(p)
	}
	if p.Items[0].TeachingMinutes != 120 || p.Items[0].EndMinute-p.Items[0].StartMinute != 135 || p.Items[0].Status != "checked" {
		t.Fatal(p.Items[0])
	}
	if p.Items[1].Status != "blocked" || p.Items[2].Status != "skipped" {
		t.Fatal(p.Items)
	}
	if _, e = s.Preview(ctx, sh, c, id, q); !errors.Is(e, access.Denied) {
		t.Fatal(e)
	}
	if _, e = s.Preview(ctx, h, "academy", id, q); !errors.Is(e, access.Denied) {
		t.Fatal(e)
	}
	old := q
	old.ExpectedRevision = 2
	if _, e = s.Preview(ctx, h, c, id, old); !errors.Is(e, Conflict) {
		t.Fatal(e)
	}
	outside := q
	outside.StartsOn = "2079-12-31"
	if _, e = s.Preview(ctx, h, c, id, outside); e == nil {
		t.Fatal("outside range accepted")
	}
	last := q
	last.Page = 100
	p, e = s.Preview(ctx, vh, c, id, last)
	if e != nil || len(p.Items) != 0 || p.Total != 3 {
		t.Fatal(p, e)
	}
	full := q
	full.StartsOn = "2080-01-01"
	full.EndsOn = "2080-12-31"
	full.Page = 1
	pageOne, e := s.Preview(ctx, h, c, id, full)
	if e != nil || len(pageOne.Items) != 40 || pageOne.Total <= 40 {
		t.Fatal(pageOne, e)
	}
	full.Page = 2
	pageTwo, e := s.Preview(ctx, h, c, id, full)
	if e != nil || len(pageTwo.Items) != pageOne.Total-40 || pageTwo.Total != pageOne.Total {
		t.Fatal(pageTwo, e)
	}
	if pageOne.Items[39].Date >= pageTwo.Items[0].Date {
		t.Fatal("overlapping pages")
	}
	// A dated shared enrollment is detected only while the unit is valid.
	off2, profile, membership, course2 := uid(), uid(), uid(), uid()
	exec("INSERT INTO education_catalog(center,id,kind,code,title,track_id) VALUES($1,$2,'course','second','درس دوم',$3)", c, course2, track)
	exec("INSERT INTO education_instructor_courses(center,instructor_id,course_id) VALUES($1,$2,$3)", c, instructor, course2)
	exec(`INSERT INTO education_offerings(center,id,year_id,period_id,class_id,course_id,title,capacity,theory_minutes,practical_minutes,session_minutes,space_kind_id,preferred_space_id) SELECT center,$3,year_id,period_id,class_id,$4,'درس دوم',capacity,theory_minutes,practical_minutes,session_minutes,space_kind_id,preferred_space_id FROM education_offerings WHERE center=$1 AND id=$2`, c, off, off2, course2)
	exec("INSERT INTO education_offering_instructors VALUES($1,$2,$3,$4)", c, off2, year, instructor)
	exec("INSERT INTO student_enrollments(center,id,year_id,account_id,track_id,grade_id,starts_on,ends_on,note) SELECT $1,$2,$3,id,$4,$5,$6::date,$6::date,'PRIVATE_NOTE' FROM accounts WHERE username=$7", c, profile, year, track, grade, start, users[3])
	exec("INSERT INTO student_class_memberships(center,id,year_id,enrollment_id,class_id,starts_on,ends_on) VALUES($1,$2,$3,$4,$5,$6::date,$6::date)", c, membership, year, profile, cl, start)
	for _, offering := range []string{off, off2} {
		exec("INSERT INTO student_unit_selections(center,year_id,enrollment_id,membership_id,offering_id,starts_on,ends_on) VALUES($1,$2,$3,$4,$5,$6::date,$6::date)", c, year, profile, membership, offering, start)
	}
	x := v.Entries[0]
	x.ID = uid()
	x.OfferingID = off2
	v.Entries = append(v.Entries, x)
	saved, e = s.Save(ctx, h, c, id, Command{RequestID: uid(), ExpectedRevision: 1, Reason: "هم‌زمان", Value: v})
	if e != nil {
		t.Fatal(e)
	}
	q.ExpectedRevision = saved.Record.Revision
	p, e = s.Preview(ctx, h, c, id, q)
	if e != nil {
		t.Fatal(e)
	}
	for _, row := range p.Items {
		found := false
		for _, issue := range row.Blockers {
			if issue.Code == "generated.students" {
				found = true
			}
		}
		if (row.Date == start) != found {
			t.Fatal(row)
		}
	}
	rawPreview, _ := json.Marshal(p)
	if strings.Contains(string(rawPreview), "PRIVATE_NOTE") {
		t.Fatal("private data leak")
	}
	var count int
	if e = db.QueryRow("SELECT count(*) FROM calendar_session_drafts WHERE center=$1", c).Scan(&count); e != nil || count != 0 {
		t.Fatal("preview persisted a draft", count, e)
	}
}
