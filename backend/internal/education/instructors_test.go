package education_test

import (
	"arezo/internal/access"
	edu "arezo/internal/education"
	"arezo/migrations"
	"context"
	"crypto/sha256"
	"database/sql"
	"errors"
	"os"
	"strconv"
	"sync"
	"testing"
	"time"
)

func TestInstructorValidationAndExceptions(t *testing.T) {
	id := "72ae0123-8755-43ef-b2cc-ab185b1c105a"
	v := edu.InstructorInput{YearID: id, DailyMinutes: 180, WeeklyMinutes: 600, CourseIDs: []string{id}, Availability: []edu.WeeklyRange{{Day: 0, TimeRange: edu.TimeRange{Start: 480, End: 600}}, {Day: 0, TimeRange: edu.TimeRange{Start: 600, End: 720}}}}
	if !edu.ValidateInstructor(v) {
		t.Fatal("adjacent intervals rejected")
	}
	v.Availability[1].Start = 599
	if edu.ValidateInstructor(v) {
		t.Fatal("overlap accepted")
	}
	v.Availability[1].Start = 600
	v.Exceptions = []edu.AvailabilityException{{Date: "2026-12-05", Ranges: []edu.TimeRange{}}}
	day, _ := time.Parse("2006-01-02", "2026-12-05")
	if got := edu.AvailabilityOn(day, v.Availability, v.Exceptions); len(got) != 0 {
		t.Fatal("closed date must replace entire week pattern")
	}
	if got := edu.AvailabilityOn(day, v.Availability, nil); len(got) != 2 {
		t.Fatal("Saturday mapping", got)
	}
	v.Exceptions[0].Ranges = []edu.TimeRange{{Start: 100, End: 150}}
	if got := edu.AvailabilityOn(day, v.Availability, v.Exceptions); len(got) != 1 || got[0].Start != 100 {
		t.Fatal("date replacement", got)
	}
	v.Exceptions = append(v.Exceptions, v.Exceptions[0])
	if edu.ValidateInstructor(v) {
		t.Fatal("duplicate date accepted")
	}
}
func TestInstructorPersistence(t *testing.T) {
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
		if _, e = db.Exec(q, args...); e != nil {
			t.Fatal(e)
		}
	}
	uid := func() string {
		t.Helper()
		var id string
		if e = db.QueryRow("SELECT gen_random_uuid()::text").Scan(&id); e != nil {
			t.Fatal(e)
		}
		return id
	}
	c := "instructors-" + strconv.FormatInt(time.Now().UnixNano(), 10)
	exec("INSERT INTO centers(slug,title,description,position) VALUES($1,'مرکز آزمون دبیر','',99)", c)
	exec("INSERT INTO accounts(username,display_name,password_hash) VALUES('instructor-manager-test','مدیر','unused'),('instructor-teacher-test','مربی','unused'),('instructor-viewer-test','مشاهده‌گر','unused') ON CONFLICT DO NOTHING")
	exec(`INSERT INTO memberships(account_id,center,role,grants) SELECT a.id,$1,v.role,v.grants FROM (VALUES ('instructor-manager-test','admin',ARRAY[]::text[]),('instructor-teacher-test','teacher',ARRAY[]::text[]),('instructor-viewer-test','deputy',ARRAY['education.view']))v(username,role,grants) JOIN accounts a USING(username)`, c)
	session := func(user string) []byte {
		h := sha256.Sum256([]byte(c + user))
		exec("INSERT INTO sessions(token_hash,account_id,center,expires_at) SELECT $1,id,$2,$3 FROM accounts WHERE username=$4", h[:], c, time.Now().Add(time.Hour), user)
		return h[:]
	}
	manager, teacher, viewer := session("instructor-manager-test"), session("instructor-teacher-test"), session("instructor-viewer-test")
	store := edu.Postgres{DB: db}
	s := edu.InstructorService{Repository: store}
	education := edu.Service{Repository: store}
	makeYear := func(title string) edu.Year {
		t.Helper()
		v, e := education.SaveYear(ctx, manager, c, "", edu.Command[edu.Year]{RequestID: uid(), Value: edu.Year{Title: title, StartsOn: "2026-09-23", EndsOn: "2027-06-22", UnitMinutes: 45, Active: true, Periods: []edu.Period{}}})
		if e != nil {
			t.Fatal(e)
		}
		return v
	}
	year, next := makeYear("اول"), makeYear("دوم")
	report := edu.Command[edu.AvailabilityInput]{
		RequestID: uid(),
		Value: edu.AvailabilityInput{YearID: year.ID, Ranges: []edu.WeeklyRange{
			{Day: 0, TimeRange: edu.TimeRange{Start: 480, End: 720}},
		}},
	}
	if _, e = s.SaveOwnAvailability(ctx, viewer, c, report); !errors.Is(e, access.Denied) {
		t.Fatal("non-teacher declaration", e)
	}
	if _, e = s.SaveOwnAvailability(ctx, teacher, "school", report); !errors.Is(e, access.Denied) {
		t.Fatal("cross-center declaration", e)
	}
	declared, e := s.SaveOwnAvailability(ctx, teacher, c, report)
	if e != nil || declared.Revision != 1 || declared.ID == "" {
		t.Fatal("declaration without teaching profile", declared, e)
	}
	retried, e := s.SaveOwnAvailability(ctx, teacher, c, report)
	if e != nil || retried.ID != declared.ID || retried.Revision != 1 {
		t.Fatal("declaration replay", retried, e)
	}
	staleReport := report
	staleReport.RequestID = uid()
	if _, e = s.SaveOwnAvailability(ctx, teacher, c, staleReport); !errors.Is(e, edu.Conflict) {
		t.Fatal("stale declaration", e)
	}
	declaredYears, e := s.OwnAvailability(ctx, teacher, c)
	if e != nil || len(declaredYears) != 2 {
		t.Fatal("teacher academic years", declaredYears, e)
	}
	for _, item := range declaredYears {
		if item.YearID == year.ID && (item.Revision != 1 || item.ID != declared.ID) ||
			item.YearID == next.ID && (item.Revision != 0 || len(item.Ranges) != 0) {
			t.Fatal("teacher declaration year isolation", item)
		}
	}
	pending, e := s.List(ctx, viewer, c, edu.Query{YearID: year.ID})
	if e != nil || pending.Total != 1 || !pending.Items[0].AvailabilityNeedsReview || pending.Items[0].AvailabilityMinutes != 0 {
		t.Fatal("pending declaration should not affect scheduling", pending, e)
	}
	var course string
	if e = db.QueryRow("INSERT INTO education_catalog(center,kind,code,title) VALUES($1,'course','art','طراحی') RETURNING id", c).Scan(&course); e != nil {
		t.Fatal(e)
	}
	empty, e := s.Read(ctx, viewer, c, "instructor-teacher-test", year.ID)
	if e != nil || empty.Revision != 0 || len(empty.Courses) != 0 || empty.Submission == nil || empty.Submission.ID != declared.ID {
		t.Fatal("unconfigured profile", e)
	}
	cmd := edu.Command[edu.InstructorInput]{RequestID: uid(), Value: edu.InstructorInput{YearID: year.ID, DailyMinutes: 180, WeeklyMinutes: 360, CourseIDs: []string{course}, Availability: []edu.WeeklyRange{{Day: 0, TimeRange: edu.TimeRange{Start: 480, End: 720}}}, Exceptions: []edu.AvailabilityException{{Date: "2026-12-05", Reason: "مرخصی", Ranges: []edu.TimeRange{}}}}}
	if _, e = s.Save(ctx, viewer, c, "instructor-teacher-test", cmd); !errors.Is(e, access.Denied) {
		t.Fatal("viewer write", e)
	}
	if _, e = s.Read(ctx, teacher, c, "instructor-teacher-test", year.ID); !errors.Is(e, access.Denied) {
		t.Fatal("teacher admin read", e)
	}
	if _, e = s.Read(ctx, manager, "school", "instructor-teacher-test", year.ID); !errors.Is(e, access.Denied) {
		t.Fatal("cross-center read", e)
	}
	var wg sync.WaitGroup
	var got [2]edu.Instructor
	var errs [2]error
	for i := range got {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			got[i], errs[i] = s.Save(ctx, manager, c, "instructor-teacher-test", cmd)
		}(i)
	}
	wg.Wait()
	for _, e := range errs {
		if e != nil {
			t.Fatal(e)
		}
	}
	if got[0].ID != got[1].ID || got[0].Revision != 1 || len(got[0].Courses) != 1 {
		t.Fatal("duplicate save", got)
	}

	prefCmd := edu.Command[edu.InstructorPreferencesInput]{RequestID: uid(), Value: edu.InstructorPreferencesInput{YearID: year.ID, Ranges: []edu.WeeklyRange{{Day: 1, TimeRange: edu.TimeRange{Start: 480, End: 540}}}}}
	if _, e = s.SavePreferences(ctx, viewer, c, "instructor-teacher-test", prefCmd); !errors.Is(e, access.Denied) {
		t.Fatal("preference permission", e)
	}
	pref, e := s.SavePreferences(ctx, manager, c, "instructor-teacher-test", prefCmd)
	if e != nil || pref.Revision != 1 {
		t.Fatal("preference save", pref, e)
	}
	again, e := s.SavePreferences(ctx, manager, c, "instructor-teacher-test", prefCmd)
	if e != nil || again.Revision != 1 {
		t.Fatal("preference replay", again, e)
	}
	bad := prefCmd
	bad.RequestID = uid()
	if _, e = s.SavePreferences(ctx, manager, c, "instructor-teacher-test", bad); !errors.Is(e, edu.Conflict) {
		t.Fatal("preference lost update", e)
	}
	if _, e = s.Preferences(ctx, manager, "school", "instructor-teacher-test", year.ID); !errors.Is(e, access.Denied) {
		t.Fatal("preference cross center", e)
	}
	if _, e = s.Preferences(ctx, manager, c, "instructor-teacher-test", next.ID); !errors.Is(e, edu.Missing) {
		t.Fatal("unconfigured profile preference", e)
	}
	if _, e = db.Exec("UPDATE education_instructor_preferences SET ranges='[{\"day\":0,\"start\":480,\"end\":540},{\"day\":0,\"start\":500,\"end\":600}]' WHERE center=$1", c); e == nil {
		t.Fatal("DB accepted overlapping preference")
	}
	replay := cmd
	replay.Value.DailyMinutes = 90
	if _, e = s.Save(ctx, manager, c, "instructor-teacher-test", replay); !errors.Is(e, edu.Conflict) {
		t.Fatal("request payload changed", e)
	}
	cmd.RequestID = uid()
	cmd.ExpectedRevision = 1
	cmd.Value.DailyMinutes = 135
	updated, e := s.Save(ctx, manager, c, "instructor-teacher-test", cmd)
	if e != nil || updated.Revision != 2 {
		t.Fatal("update", e)
	}

	persisted, e := s.Preferences(ctx, viewer, c, "instructor-teacher-test", year.ID)
	if e != nil || persisted.Revision != 1 || len(persisted.Ranges) != 1 || persisted.Ranges[0].Day != 1 {
		t.Fatal("old profile save wiped preferences", persisted, e)
	}
	prefCmd.RequestID = uid()
	prefCmd.ExpectedRevision = 1
	prefCmd.Value.Ranges = nil
	cleared, e := s.SavePreferences(ctx, manager, c, "instructor-teacher-test", prefCmd)
	if e != nil || cleared.Revision != 2 || len(cleared.Ranges) != 0 {
		t.Fatal("preference clear", cleared, e)
	}
	var audit int
	if e = db.QueryRow("SELECT count(*) FROM education_audit WHERE center=$1 AND resource='education.InstructorPreferences'", c).Scan(&audit); e != nil || audit != 2 {
		t.Fatal("preference audit", audit, e)
	}
	cmd.RequestID = uid()
	if _, e = s.Save(ctx, manager, c, "instructor-teacher-test", cmd); !errors.Is(e, edu.Conflict) {
		t.Fatal("lost update", e)
	}
	fresh, e := s.Read(ctx, viewer, c, "instructor-teacher-test", year.ID)
	if e != nil || fresh.DailyMinutes != 135 || len(fresh.Exceptions) != 1 || fresh.Timezone != "Asia/Tehran" {
		t.Fatal("reload", e)
	}
	otherYear, e := s.Read(ctx, viewer, c, "instructor-teacher-test", next.ID)
	if e != nil || otherYear.Revision != 0 {
		t.Fatal("year leakage", e)
	}
	list, e := s.List(ctx, viewer, c, edu.Query{YearID: year.ID, Search: "مربی"})
	if e != nil || list.Total != 1 || list.Items[0].AvailabilityMinutes != 240 || list.Items[0].CourseCount != 1 || list.Items[0].AvailabilityNeedsReview {
		t.Fatalf("directory %+v %v", list, e)
	}
	report.RequestID = uid()
	report.ExpectedRevision = 1
	report.Value.Ranges = []edu.WeeklyRange{}
	if result, e := s.SaveOwnAvailability(ctx, teacher, c, report); e != nil || result.Revision != 2 || len(result.Ranges) != 0 {
		t.Fatal("clear declared availability", result, e)
	}
	list, e = s.List(ctx, viewer, c, edu.Query{YearID: year.ID})
	if e != nil || list.Total != 1 || list.Items[0].AvailabilityMinutes != 240 || !list.Items[0].AvailabilityNeedsReview {
		t.Fatal("cleared declaration should preserve the confirmed schedule", list, e)
	}
	cmd.RequestID = uid()
	cmd.ExpectedRevision = 2
	cmd.Value.Exceptions[0].Date = "2028-01-01"
	if _, e = s.Save(ctx, manager, c, "instructor-teacher-test", cmd); !errors.Is(e, edu.Invalid) {
		t.Fatal("exception outside year", e)
	}
	cmd.Value.Exceptions[0].Date = "2026-12-05"
	cmd.RequestID = uid()
	cmd.Value.CourseIDs = []string{uid()}
	if _, e = s.Save(ctx, manager, c, "instructor-teacher-test", cmd); e == nil {
		t.Fatal("missing course accepted")
	}
	exec("UPDATE education_catalog SET active=false WHERE center=$1 AND id=$2", c, course)
	cmd.RequestID = uid()
	cmd.Value.CourseIDs = []string{course}
	if _, e = s.Save(ctx, manager, c, "instructor-teacher-test", cmd); !errors.Is(e, edu.Invalid) {
		t.Fatal("inactive course accepted", e)
	}
	exec("UPDATE memberships SET active=false WHERE center=$1 AND account_id=(SELECT id FROM accounts WHERE username='instructor-teacher-test')", c)
	if _, e = s.OwnAvailability(ctx, teacher, c); !errors.Is(e, access.Denied) {
		t.Fatal("teacher identity revocation", e)
	}
	if _, e = s.Read(ctx, manager, c, "instructor-teacher-test", year.ID); !errors.Is(e, edu.Missing) {
		t.Fatal("inactive teacher available", e)
	}
	exec("UPDATE memberships SET grants=ARRAY[]::text[] WHERE center=$1 AND account_id=(SELECT id FROM accounts WHERE username='instructor-viewer-test')", c)
	if _, e = s.List(ctx, viewer, c, edu.Query{YearID: year.ID}); !errors.Is(e, access.Denied) {
		t.Fatal("revocation ignored", e)
	}
}
