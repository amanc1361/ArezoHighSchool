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

func TestSpacesClassesAndOffering(t *testing.T) {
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
	c := "planning-test-" + strconv.FormatInt(time.Now().UnixNano(), 10)
	exec("INSERT INTO centers(slug,title,description,position) VALUES($1,'مرکز منابع','',99)", c)
	exec("INSERT INTO accounts(username,display_name,password_hash) VALUES('planning-manager-test','مدیر','unused'),('planning-viewer-test','مشاهده‌گر','unused'),('planning-teacher-test','دبیر','unused') ON CONFLICT DO NOTHING")
	exec(`INSERT INTO memberships(account_id,center,role,grants) SELECT a.id,$1,v.role,v.grants FROM (VALUES('planning-manager-test','admin',ARRAY[]::text[]),('planning-viewer-test','deputy',ARRAY['education.view']),('planning-teacher-test','teacher',ARRAY[]::text[]))v(username,role,grants) JOIN accounts a USING(username)`, c)
	session := func(user string) []byte {
		h := sha256.Sum256([]byte(c + user))
		exec("INSERT INTO sessions(token_hash,account_id,center,expires_at) SELECT $1,id,$2,$3 FROM accounts WHERE username=$4", h[:], c, time.Now().Add(time.Hour), user)
		return h[:]
	}
	manager, viewer, teacher := session("planning-manager-test"), session("planning-viewer-test"), session("planning-teacher-test")
	store := edu.Postgres{DB: db}
	s := edu.PlanningService{Repository: store}
	education := edu.Service{Repository: store}
	staff := edu.InstructorService{Repository: store}
	def := func(kind, title string) edu.ResourceDefinition {
		t.Helper()
		v, e := s.SaveDefinition(ctx, manager, c, "", edu.Command[edu.ResourceDefinition]{RequestID: uid(), Value: edu.ResourceDefinition{Kind: kind, Code: uid(), Title: title, Active: true}})
		if e != nil {
			t.Fatal(e)
		}
		return v
	}
	kind := def("space-type", "کارگاه")
	equipment := def("equipment", "سه‌پایه")
	if _, e = s.Definitions(ctx, teacher, c, edu.Query{Kind: "equipment"}); !errors.Is(e, access.Denied) {
		t.Fatal("teacher read without grant", e)
	}
	if _, e = s.SaveDefinition(ctx, viewer, c, "", edu.Command[edu.ResourceDefinition]{RequestID: uid(), Value: edu.ResourceDefinition{Kind: "equipment", Code: uid(), Title: "ممنوع", Active: true}}); !errors.Is(e, access.Denied) {
		t.Fatal("viewer write", e)
	}
	roomCommand := edu.Command[edu.SpaceRecord]{RequestID: uid(), Value: edu.SpaceRecord{Code: uid(), Title: "کارگاه ۱۸نفره", KindID: kind.ID, Capacity: 18, Equipment: []edu.StockItem{{ID: equipment.ID, Quantity: 18}}, Active: true}}
	var wg sync.WaitGroup
	var rooms [2]edu.SpaceRecord
	var errs [2]error
	for i := range rooms {
		wg.Add(1)
		go func(i int) { defer wg.Done(); rooms[i], errs[i] = s.SaveSpace(ctx, manager, c, "", roomCommand) }(i)
	}
	wg.Wait()
	for _, e := range errs {
		if e != nil {
			t.Fatal(e)
		}
	}
	room := rooms[0]
	if rooms[1].ID != room.ID || room.Equipment[0].Title != equipment.Title {
		t.Fatal("duplicate creation/canonical title")
	}
	duplicateCode := roomCommand
	duplicateCode.RequestID = uid()
	if _, e = s.SaveSpace(ctx, manager, c, "", duplicateCode); !errors.Is(e, edu.Invalid) {
		t.Fatal("duplicate code must be a correctable validation error", e)
	}
	checks, e := s.CheckSpaces(ctx, viewer, c, edu.Query{}, edu.SpaceNeed{KindID: kind.ID, Capacity: 19, Equipment: []edu.StockItem{{ID: equipment.ID, Title: "جعلی", Quantity: 20}}})
	if e != nil || len(checks.Items) != 1 || len(checks.Items[0].Blockers) != 2 || checks.Items[0].Suitable {
		t.Fatalf("shortages %+v %v", checks, e)
	}
	if _, e = s.Space(ctx, manager, "school", room.ID); !errors.Is(e, access.Denied) {
		t.Fatal("cross-center room", e)
	}
	cat := func(kind, title, parent string) edu.Catalog {
		t.Helper()
		v, e := education.SaveCatalog(ctx, manager, c, "", edu.Command[edu.Catalog]{RequestID: uid(), Value: edu.Catalog{Kind: kind, Code: uid(), Title: title, TrackID: parent, Active: true}})
		if e != nil {
			t.Fatal(e)
		}
		return v
	}
	track := cat("track", "گرافیک", "")
	grade := cat("grade", "دهم", "")
	course := cat("course", "طراحی", track.ID)
	year, e := education.SaveYear(ctx, manager, c, "", edu.Command[edu.Year]{RequestID: uid(), Value: edu.Year{Title: "سال نخست", StartsOn: "2026-09-23", EndsOn: "2027-06-22", UnitMinutes: 45, Active: true, Periods: []edu.Period{{Title: "نیم‌سال اول", StartsOn: "2026-09-23", EndsOn: "2027-01-20"}}}})
	if e != nil {
		t.Fatal(e)
	}
	class, e := s.SaveClass(ctx, manager, c, "", edu.Command[edu.ClassRecord]{RequestID: uid(), Value: edu.ClassRecord{YearID: year.ID, TrackID: track.ID, GradeID: grade.ID, Code: "10a", Title: "دهم الف", Capacity: 18, Active: true}})
	if e != nil {
		t.Fatal(e)
	}
	profile, e := staff.Save(ctx, manager, c, "planning-teacher-test", edu.Command[edu.InstructorInput]{RequestID: uid(), Value: edu.InstructorInput{YearID: year.ID, DailyMinutes: 270, WeeklyMinutes: 540, CourseIDs: []string{course.ID}, Availability: []edu.WeeklyRange{{Day: 0, TimeRange: edu.TimeRange{Start: 480, End: 750}}}, Exceptions: []edu.AvailabilityException{}}})
	if e != nil {
		t.Fatal(e)
	}
	options, e := s.Options(ctx, viewer, c, edu.PlanningQuery{Query: edu.Query{Kind: "instructor", YearID: year.ID}, CourseID: course.ID})
	if e != nil || options.Total != 1 || options.Items[0].ID != profile.ID {
		t.Fatalf("qualified teacher %+v %v", options, e)
	}

	extraProfiles := []edu.PlanningOption{}
	for _, user := range []string{"planning-second-test", "planning-third-test"} {
		exec("INSERT INTO accounts(username,display_name,password_hash) VALUES($1,$2,'unused') ON CONFLICT DO NOTHING", user, "همکار "+user)
		exec("INSERT INTO memberships(account_id,center,role) SELECT id,$1,'teacher' FROM accounts WHERE username=$2", c, user)
		extra, e := staff.Save(ctx, manager, c, user, edu.Command[edu.InstructorInput]{RequestID: uid(), Value: edu.InstructorInput{YearID: year.ID, DailyMinutes: 270, WeeklyMinutes: 540, CourseIDs: []string{course.ID}, Availability: []edu.WeeklyRange{{Day: 0, TimeRange: edu.TimeRange{Start: 480, End: 750}}}, Exceptions: []edu.AvailabilityException{}}})
		if e != nil {
			t.Fatal(e)
		}
		extraProfiles = append(extraProfiles, edu.PlanningOption{ID: extra.ID})
	}
	cmd := edu.Command[edu.Offering]{RequestID: uid(), Value: edu.Offering{YearID: year.ID, ClassID: class.ID, PeriodID: year.Periods[0].ID, CourseID: course.ID, Title: "کارگاه طراحی", Capacity: 18, PracticalMinutes: 540, SessionMinutes: []int{135, 180}, SpaceKindID: kind.ID, SpaceID: room.ID, Instructors: []edu.PlanningOption{{ID: profile.ID, Title: "جعلی"}}, Equipment: []edu.StockItem{{ID: equipment.ID, Title: "جعلی", Quantity: 18}}, Active: true}}
	cmd.Value.Instructors = append(cmd.Value.Instructors, extraProfiles...)
	invalid := cmd
	invalid.RequestID = uid()
	invalid.Value.Capacity = 19
	if _, e = s.SaveOffering(ctx, manager, c, "", invalid); !errors.Is(e, edu.Invalid) {
		t.Fatal("oversized offering", e)
	}
	invalid = cmd
	invalid.RequestID = uid()
	invalid.Value.Equipment = []edu.StockItem{{ID: equipment.ID, Quantity: 19}}
	if _, e = s.SaveOffering(ctx, manager, c, "", invalid); !errors.Is(e, edu.Invalid) {
		t.Fatal("insufficient equipment", e)
	}
	offering, e := s.SaveOffering(ctx, manager, c, "", cmd)
	if e != nil || offering.Instructors[0].Title == "جعلی" || len(offering.Blockers) > 0 {
		t.Fatalf("offering %+v %v", offering, e)
	}
	retry, e := s.SaveOffering(ctx, manager, c, "", cmd)
	if e != nil || retry.ID != offering.ID {
		t.Fatal("offering replay", e)
	}
	if _, e = s.SaveOffering(ctx, viewer, c, "", cmd); !errors.Is(e, access.Denied) {
		t.Fatal("viewer offering write", e)
	}
	cmd.RequestID = uid()
	cmd.ExpectedRevision = 1
	updated, e := s.SaveOffering(ctx, manager, c, offering.ID, cmd)
	if e != nil || updated.Revision != 2 {
		t.Fatal("offering update", e)
	}
	cmd.RequestID = uid()
	if _, e = s.SaveOffering(ctx, manager, c, offering.ID, cmd); !errors.Is(e, edu.Conflict) {
		t.Fatal("stale offering save", e)
	}
	// Resource changes are visible as actionable blockers, not silent readiness.
	room.Capacity = 17
	room.Equipment[0].Quantity = 17
	roomRequest := edu.Command[edu.SpaceRecord]{RequestID: uid(), ExpectedRevision: room.Revision, Value: room}
	room, e = s.SaveSpace(ctx, manager, c, room.ID, roomRequest)
	if e != nil {
		t.Fatal(e)
	}
	changed, e := s.Offering(ctx, viewer, c, offering.ID)
	if e != nil || len(changed.Blockers) != 2 {
		t.Fatalf("resource drift %+v %v", changed.Blockers, e)
	}
	cmd.RequestID = uid()
	cmd.ExpectedRevision = 2
	if _, e = s.SaveOffering(ctx, manager, c, offering.ID, cmd); !errors.Is(e, edu.Invalid) {
		t.Fatal("save did not revalidate room", e)
	}
	// One offering's approved minutes do not multiply by teacher count.
	if changed.PracticalMinutes != 540 || len(changed.Instructors) != 3 {
		t.Fatal("approved minutes changed")
	}
	badClass := class
	badClass.Capacity = 17
	if _, e = s.SaveClass(ctx, manager, c, class.ID, edu.Command[edu.ClassRecord]{RequestID: uid(), ExpectedRevision: 1, Value: badClass}); !errors.Is(e, edu.Invalid) {
		t.Fatal("class capacity reduced below offering", e)
	}
	duplicate := roomRequest
	duplicate.RequestID = uid()
	duplicate.ExpectedRevision = 1
	if _, e = s.SaveSpace(ctx, manager, c, room.ID, duplicate); !errors.Is(e, edu.Conflict) {
		t.Fatal("room lost update", e)
	}

	for n := 0; n < 21; n++ {
		exec("INSERT INTO education_resource_definitions(center,kind,code,title) VALUES($1,'equipment',$2,$3)", c, "page-"+strconv.Itoa(n), "تجهیز صفحه‌بندی "+strconv.Itoa(n))
	}
	paged, e := s.Definitions(ctx, viewer, c, edu.Query{Kind: "equipment", Search: "تجهیز صفحه‌بندی", Page: 2})
	if e != nil || paged.Total != 21 || len(paged.Items) != 1 {
		t.Fatalf("pagination %+v %v", paged, e)
	}
	// A teacher from another year is not a valid assignment, even if the course matches.
	otherYear, e := education.SaveYear(ctx, manager, c, "", edu.Command[edu.Year]{RequestID: uid(), Value: edu.Year{Title: "سال دیگر", StartsOn: "2027-09-23", EndsOn: "2028-06-22", UnitMinutes: 45, Active: true, Periods: []edu.Period{}}})
	if e != nil {
		t.Fatal(e)
	}
	otherProfile, e := staff.Save(ctx, manager, c, "planning-teacher-test", edu.Command[edu.InstructorInput]{RequestID: uid(), Value: edu.InstructorInput{YearID: otherYear.ID, DailyMinutes: 270, WeeklyMinutes: 540, CourseIDs: []string{course.ID}, Availability: []edu.WeeklyRange{{Day: 0, TimeRange: edu.TimeRange{Start: 480, End: 750}}}, Exceptions: []edu.AvailabilityException{}}})
	if e != nil {
		t.Fatal(e)
	}
	wrongYear := cmd
	wrongYear.RequestID = uid()
	wrongYear.Value.Instructors = []edu.PlanningOption{{ID: otherProfile.ID}}
	if _, e = s.SaveOffering(ctx, manager, c, offering.ID, wrongYear); !errors.Is(e, edu.Invalid) {
		t.Fatal("teacher from other year accepted", e)
	}
	exec("UPDATE memberships SET grants=ARRAY[]::text[] WHERE center=$1 AND account_id=(SELECT id FROM accounts WHERE username='planning-viewer-test')", c)
	if _, e = s.Offering(ctx, viewer, c, offering.ID); !errors.Is(e, access.Denied) {
		t.Fatal("revoked read", e)
	}
}
