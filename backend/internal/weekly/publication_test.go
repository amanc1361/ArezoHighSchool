package weekly

import (
	"arezo/internal/access"
	"arezo/internal/education"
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
	"time"
)

func TestAtomicPublication(t *testing.T) {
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
	end := first.AddDate(0, 0, 6).Format("2006-01-02")
	exec("UPDATE memberships SET grants=grants||ARRAY['calendar.publications.publish','calendar.publications.view','calendar.publications.withdraw','calendar.publications.mine'] WHERE center=$1 AND account_id=(SELECT id FROM accounts WHERE username=$2)", c, users[0])
	exec("UPDATE memberships SET grants=array_append(grants,'calendar.publications.view') WHERE center=$1 AND account_id=(SELECT id FROM accounts WHERE username=$2)", c, users[1])
	profile, membership := uid(), uid()
	exec("INSERT INTO student_enrollments(center,id,year_id,account_id,track_id,grade_id,starts_on,ends_on,note) SELECT $1,$2,$3,id,$4,$5,'2080-01-01','2080-12-31','PRIVATE_NOTE' FROM accounts WHERE username=$6", c, profile, year, track, grade, users[3])
	exec("INSERT INTO student_class_memberships(center,id,year_id,enrollment_id,class_id,starts_on,ends_on) VALUES($1,$2,$3,$4,$5,'2080-01-01','2080-12-31')", c, membership, year, profile, cl)
	exec("INSERT INTO student_unit_selections(center,year_id,enrollment_id,membership_id,offering_id,starts_on,ends_on) VALUES($1,$2,$3,$4,$5,'2080-01-01','2080-12-31')", c, year, profile, membership, off)
	v := Input{YearID: year, PatternID: pattern.ID, Title: "نسخهٔ قطعی", ClassIDs: []string{cl}, Goals: []Goal{}, Entries: []Entry{{ID: uid(), ClassID: cl, OfferingID: off, SpaceID: room, SlotIDs: []string{sat, second}, InstructorIDs: []string{instructor}, LessonKind: "theory"}}, Active: true}
	saved, e := s.Save(ctx, h, c, "", Command{RequestID: uid(), Reason: "ثبت", Value: v})
	if e != nil {
		t.Fatal(e)
	}
	alt, e := s.Save(ctx, h, c, "", Command{RequestID: uid(), Reason: "جایگزین", Value: v})
	if e != nil {
		t.Fatal(e)
	}
	pub := PublicationService{Repository: Postgres{DB: db}}
	q := PreviewQuery{ExpectedRevision: 1, StartsOn: start, EndsOn: end, Page: 1}
	p, e := pub.Prepare(ctx, h, c, saved.Record.ID, q)
	if e != nil || p.Token == "" || p.BlockerCount != 0 || p.Sessions != 1 {
		t.Fatal(p, e)
	}
	p2, e := pub.Prepare(ctx, h, c, alt.Record.ID, q)
	if e != nil || p2.Token == "" {
		t.Fatal(p2, e)
	}
	if _, e = pub.Prepare(ctx, vh, c, saved.Record.ID, q); !errors.Is(e, access.Denied) {
		t.Fatal(e)
	}
	commands := []PublishCommand{{RequestID: uid(), Token: p.Token, Reason: "انتشار"}, {RequestID: uid(), Token: p2.Token, Reason: "انتشار جایگزین"}}
	var wg sync.WaitGroup
	results := make(chan Publication, 2)
	errs := make(chan error, 2)
	for _, cmd := range commands {
		wg.Add(1)
		go func(cmd PublishCommand) {
			defer wg.Done()
			out, e := pub.Publish(ctx, h, c, cmd)
			results <- out
			errs <- e
		}(cmd)
	}
	wg.Wait()
	close(results)
	close(errs)
	success := 0
	for e := range errs {
		if e == nil {
			success++
		}
	}
	if success != 1 {
		t.Fatal("concurrent reservations", success)
	}
	var published Publication
	for r := range results {
		if r.ID != "" {
			published = r
		}
	}
	var count int
	if e = db.QueryRow("SELECT count(*) FROM calendar_publications WHERE center=$1", c).Scan(&count); e != nil || count != 1 {
		t.Fatal(count, e)
	}
	if e = db.QueryRow("SELECT count(*) FROM calendar_reservations WHERE center=$1 AND released_at IS NULL", c).Scan(&count); e != nil || count != 4 {
		t.Fatal(count, e)
	}
	winner := commands[0]
	if published.PlanID == alt.Record.ID {
		winner = commands[1]
	}
	replay, e := pub.Publish(ctx, h, c, winner)
	if e != nil || replay.ID != published.ID {
		t.Fatal(replay, e)
	}
	teacherHash := session(users[2])
	teacherAgenda, e := pub.Agenda(ctx, teacherHash, c, start, end, 1)
	if e != nil || teacherAgenda.Total != 1 {
		t.Fatal(teacherAgenda, e)
	}
	studentAgenda, e := pub.Agenda(ctx, sh, c, start, end, 1)
	if e != nil || studentAgenda.Total != 1 {
		t.Fatal(studentAgenda, e)
	}
	if _, e = pub.Published(ctx, sh, c, published.ID, 1); !errors.Is(e, access.Denied) {
		t.Fatal(e)
	}
	detail, e := pub.Published(ctx, h, c, published.ID, 1)
	if e != nil || detail.Sessions.Total != 1 || detail.Sessions.Items[0].TeachingMinutes != 120 {
		t.Fatal(detail, e)
	}
	printed, e := pub.Print(ctx, h, c, published.ID)
	if e != nil || len(printed.Sessions) != 1 || printed.Sessions[0].ClassID == "" || len(printed.Sessions[0].InstructorIDs) != 1 {
		t.Fatal(printed, e)
	}
	if len(printed.Students) != 1 || printed.Students[0].Name == "" || len(printed.Sessions[0].StudentIDs) != 1 || printed.Sessions[0].StudentIDs[0] != printed.Students[0].ID {
		t.Fatal("print students", printed.Students, printed.Sessions[0].StudentIDs)
	}
	if _, e = pub.Print(ctx, sh, c, published.ID); !errors.Is(e, access.Denied) {
		t.Fatal("student print access", e)
	}
	testClassroomSessionBridge(t, db, c, off, teacherHash, sh)
	testAttendanceRegister(t, db, c, published.ID, h, teacherHash, sh, vh)

	// Soft preferences remain editable even while future published resources are guarded.
	exec("UPDATE memberships SET grants=array_append(grants,'education.manage') WHERE center=$1 AND account_id=(SELECT id FROM accounts WHERE username=$2)", c, users[0])
	preferenceService := education.InstructorService{Repository: education.Postgres{DB: db}}
	preference, e := preferenceService.SavePreferences(ctx, h, c, users[2], education.Command[education.InstructorPreferencesInput]{RequestID: uid(), Value: education.InstructorPreferencesInput{YearID: year, Ranges: []education.WeeklyRange{{Day: 1, TimeRange: education.TimeRange{Start: 480, End: 540}}}}})
	if e != nil || preference.Revision != 1 {
		t.Fatal("published teacher preference save", preference, e)
	}
	report, e := preferenceService.SaveOwnAvailability(ctx, teacherHash, c, education.Command[education.AvailabilityInput]{
		RequestID: uid(),
		Value:     education.AvailabilityInput{YearID: year, Ranges: []education.WeeklyRange{}},
	})
	if e != nil || report.Revision != 1 {
		t.Fatal("teacher declaration after publication", report, e)
	}
	if _, e = db.Exec("UPDATE education_instructors SET daily_minutes=daily_minutes+1 WHERE center=$1 AND id=$2", c, instructor); e == nil {
		t.Fatal("soft save weakened hard published teacher guard")
	}
	afterPreference, e := pub.Published(ctx, h, c, published.ID, 1)
	beforeJSON, _ := json.Marshal(detail)
	afterJSON, _ := json.Marshal(afterPreference)
	if e != nil || string(beforeJSON) != string(afterJSON) {
		t.Fatal("preference or declaration changed publication", e)
	}
	// Source changes and deletion cannot invalidate a future roster/reservation.
	if _, e = db.Exec("UPDATE education_spaces SET capacity=19 WHERE center=$1 AND id=$2", c, room); e == nil {
		t.Fatal("published room mutated")
	}
	if _, e = db.Exec("UPDATE student_unit_selections SET ends_on='2080-01-01' WHERE center=$1 AND offering_id=$2", c, off); e == nil {
		t.Fatal("published roster mutated")
	}
	if _, e = db.Exec("UPDATE calendar_published_sessions SET start_minute=490 WHERE center=$1", c); e == nil {
		t.Fatal("snapshot mutated")
	}
	// Database exclusion remains authoritative even if application checks are bypassed.
	tx, e := db.BeginTx(ctx, nil)
	if e != nil {
		t.Fatal(e)
	}
	var fake string
	e = tx.QueryRow(`INSERT INTO calendar_published_sessions(center,publication_id,year_id,entry_id,offering_id,class_id,space_id,session_date,start_minute,end_minute,teaching_minutes,starts_at,ends_at,lesson_kind,snapshot) SELECT center,publication_id,year_id,gen_random_uuid(),offering_id,class_id,space_id,session_date,start_minute,end_minute,teaching_minutes,starts_at,ends_at,lesson_kind,snapshot FROM calendar_published_sessions WHERE center=$1 RETURNING id`, c).Scan(&fake)
	if e != nil {
		t.Fatal(e)
	}
	_, e = tx.Exec(`INSERT INTO calendar_reservations(center,session_id,kind,resource_key,starts_at,ends_at) SELECT center,$2,kind,resource_key,starts_at,ends_at FROM calendar_reservations WHERE center=$1 AND kind='space'`, c, fake)
	if e == nil {
		t.Fatal("exclusion missing")
	}
	tx.Rollback()
	withdraw := WithdrawCommand{RequestID: uid(), ExpectedRevision: published.Revision, Reason: "لغو آینده برای اصلاح"}
	out, e := pub.Withdraw(ctx, h, c, published.ID, withdraw)
	if e != nil || out.Status != "withdrawn" || out.Cancelled != 1 {
		t.Fatal(out, e)
	}
	out, e = pub.Withdraw(ctx, h, c, published.ID, withdraw)
	if e != nil || out.Revision != 2 {
		t.Fatal(out, e)
	}
	if e = db.QueryRow("SELECT count(*) FROM calendar_reservations WHERE center=$1 AND released_at IS NULL", c).Scan(&count); e != nil || count != 0 {
		t.Fatal(count, e)
	}
	studentAgenda, e = pub.Agenda(ctx, sh, c, start, end, 1)
	if e != nil || studentAgenda.Items[0].State != "cancelled" {
		t.Fatal(studentAgenda, e)
	}
	exec("UPDATE education_spaces SET capacity=21 WHERE center=$1 AND id=$2", c, room)
	// A previously prepared token cannot publish after sources changed, even when valid.
	pp, e := pub.Prepare(ctx, h, c, saved.Record.ID, q)
	if e != nil || pp.Token == "" {
		t.Fatal(pp, e)
	}
	exec("UPDATE education_spaces SET title='فضای جدید' WHERE center=$1 AND id=$2", c, room)
	if _, e = pub.Publish(ctx, h, c, PublishCommand{RequestID: uid(), Token: pp.Token, Reason: "تأیید قدیمی"}); e == nil {
		t.Fatal("stale preparation accepted")
	}
	// Print is a complete export even when the ordinary detail is paginated.
	exec(`INSERT INTO calendar_published_sessions(center,publication_id,year_id,entry_id,offering_id,class_id,space_id,session_date,start_minute,end_minute,teaching_minutes,starts_at,ends_at,lesson_kind,snapshot,state) SELECT s.center,s.publication_id,s.year_id,gen_random_uuid(),s.offering_id,s.class_id,s.space_id,s.session_date,s.start_minute,s.end_minute,s.teaching_minutes,s.starts_at,s.ends_at,s.lesson_kind,s.snapshot,'cancelled' FROM calendar_published_sessions s CROSS JOIN generate_series(1,45) WHERE s.center=$1`, c)
	printed, e = pub.Print(ctx, h, c, published.ID)
	if e != nil || len(printed.Sessions) != 46 || printed.Sessions[0].Snapshot.SpaceTitle == "فضای جدید" {
		t.Fatal("complete immutable print", len(printed.Sessions), e)
	}
	detail, e = pub.Published(ctx, h, c, published.ID, 1)
	if e != nil || len(detail.Sessions.Items) != 40 || detail.Sessions.Total != 46 {
		t.Fatal(detail, e)
	}

	testSessionChanges(t, db, c, published.ID, h, teacherHash, sh)
	testAttendanceReports(t, db, c, published.ID, h, teacherHash, sh)

}
