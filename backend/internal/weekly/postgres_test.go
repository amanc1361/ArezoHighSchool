package weekly

import (
	"arezo/internal/access"
	"arezo/internal/deletion"
	"arezo/internal/timetable"
	"arezo/migrations"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"errors"
	"os"
	"sync"
	"testing"
)

func TestWeeklyPlanIntegrity(t *testing.T) {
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
	v := Input{YearID: year, PatternID: pattern.ID, Title: "برنامه", ClassIDs: []string{cl}, Goals: []Goal{{OfferingID: off, Minutes: 120}}, Entries: []Entry{{ID: uid(), ClassID: cl, OfferingID: off, SpaceID: room, SlotIDs: []string{sat}, InstructorIDs: []string{instructor}, LessonKind: "theory"}}, Active: true}
	check := func(id string, v Input) Detail {
		t.Helper()
		d, e := s.Check(ctx, h, c, id, v)
		if e != nil {
			t.Fatal(e)
		}
		return d
	}
	has := func(d Detail, code string) bool {
		for _, i := range d.Report.Blockers {
			if i.Code == code {
				return true
			}
		}
		return false
	}
	first := check("", v)
	if !first.Report.Feasible || len(first.Report.Progress) != 1 || first.Report.Progress[0].WeeklyMinutes != 60 {
		t.Fatal(first.Report)
	}
	// Multi-bell teaching excludes the explicit break from teaching load.
	multi := v
	multi.Entries = append([]Entry(nil), v.Entries...)
	multi.Entries[0].SlotIDs = []string{sat, second}
	d := check("", multi)
	if !d.Report.Feasible || d.Report.Progress[0].WeeklyMinutes != 120 {
		t.Fatal(d.Report)
	}
	// Saturday's availability uses the same Saturday=0 contract as teacher profiles.
	exec("UPDATE education_instructors SET availability='[{\"day\":0,\"start\":480,\"end\":1080}]' WHERE center=$1 AND id=$2", c, instructor)
	if !check("", v).Report.Feasible {
		t.Fatal("Saturday mapping")
	}
	other := v
	other.Entries = append([]Entry(nil), v.Entries...)
	other.Entries[0].SlotIDs = []string{sun}
	if !has(check("", other), "instructor.unavailable") {
		t.Fatal("Sunday mapping")
	}
	exec("UPDATE education_instructors SET availability=$3 WHERE center=$1 AND id=$2", c, instructor, string(raw))
	overlap := v
	overlap.Entries = append([]Entry(nil), v.Entries...)
	x := v.Entries[0]
	x.ID = uid()
	overlap.Entries = append(overlap.Entries, x)
	for _, code := range []string{"overlap.class", "overlap.space", "overlap.instructor"} {
		if !has(check("", overlap), code) {
			t.Fatal(code)
		}
	}
	cmd := Command{RequestID: uid(), Reason: "ثبت", Value: v}
	var wg sync.WaitGroup
	results := make(chan Detail, 2)
	errs := make(chan error, 2)
	for range 2 {
		wg.Add(1)
		go func() { defer wg.Done(); d, e := s.Save(ctx, h, c, "", cmd); results <- d; errs <- e }()
	}
	wg.Wait()
	close(results)
	close(errs)
	for e := range errs {
		if e != nil {
			t.Fatal(e)
		}
	}
	var saved Detail
	for d := range results {
		if saved.Record.ID != "" && saved.Record.ID != d.Record.ID {
			t.Fatal("duplicate plan")
		}
		saved = d
	}
	id := saved.Record.ID
	for _, kind := range []string{"years", "patterns", "classes", "offerings", "spaces", "instructors"} {
		options, e := s.Options(ctx, vh, c, kind, Query{YearID: year, PatternID: pattern.ID, PeriodID: period, ClassID: cl, OfferingID: off})
		if e != nil || len(options.Items) == 0 {
			t.Fatal(kind, options, e)
		}
	}
	list, e := s.List(ctx, vh, c, Query{YearID: year})
	if e != nil || list.Total != 1 {
		t.Fatal(list, e)
	}
	if _, e = s.Save(ctx, vh, c, "", Command{RequestID: uid(), Reason: "deny", Value: v}); !errors.Is(e, access.Denied) {
		t.Fatal(e)
	}
	if _, e = s.Read(ctx, sh, c, id); !errors.Is(e, access.Denied) {
		t.Fatal(e)
	}
	if _, e = s.Read(ctx, h, "academy", id); !errors.Is(e, access.Denied) {
		t.Fatal(e)
	}
	v.Title = "اصلاح"
	updated, e := s.Save(ctx, h, c, id, Command{RequestID: uid(), ExpectedRevision: 1, Reason: "اصلاح عنوان", Value: v})
	if e != nil || updated.Record.Revision != 2 {
		t.Fatal(updated, e)
	}
	if _, e = s.Save(ctx, h, c, id, Command{RequestID: uid(), ExpectedRevision: 1, Reason: "قدیمی", Value: v}); !errors.Is(e, Conflict) {
		t.Fatal(e)
	}
	replay, e := s.Save(ctx, h, c, "", cmd)
	if e != nil || replay.Record.Title != v.Title {
		t.Fatal(replay, e)
	}
	// Changing the source bells must never rewrite the plan's pinned snapshot.
	pinput := pattern.Input
	pinput.Title = "عنوان جدید"
	_, e = bells.Save(ctx, h, c, pattern.ID, timetable.Command{RequestID: uid(), ExpectedRevision: 1, Reason: "تغییر الگو", Value: pinput})
	if e != nil {
		t.Fatal(e)
	}
	read, e := s.Read(ctx, h, c, id)
	if e != nil || read.Record.Pattern.Revision != 1 || read.Record.Pattern.Title != pattern.Title {
		t.Fatal(read, e)
	}
	history, e := s.History(ctx, vh, c, id, 1)
	if e != nil || history.Total != 2 || history.Items[0].Before.Title != "برنامه" {
		t.Fatal(history, e)
	}
	del := deletion.Service{DB: db}
	preview, e := del.Preview(ctx, h, c, "weekly-plans", id, "delete")
	if e != nil || !preview.Allowed {
		t.Fatal(preview, e)
	}
	if e = del.Apply(ctx, h, c, "weekly-plans", id, "delete", deletion.Command{RequestID: uid(), Token: preview.Token}); e != nil {
		t.Fatal(e)
	}
	preview, e = del.Preview(ctx, h, c, "weekly-plans", id, "restore")
	if e != nil || !preview.Allowed {
		t.Fatal(preview, e)
	}
	if e = del.Apply(ctx, h, c, "weekly-plans", id, "restore", deletion.Command{RequestID: uid(), Token: preview.Token}); e != nil {
		t.Fatal(e)
	}
	read, e = s.Read(ctx, h, c, id)
	if e != nil || read.Record.Active {
		t.Fatal(read, e)
	}
}
