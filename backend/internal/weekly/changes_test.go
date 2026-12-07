package weekly

import (
	"arezo/internal/access"
	"arezo/internal/attendance"
	"context"
	"database/sql"
	"errors"
	"strings"
	"sync"
	"testing"
	"time"
)

func testSessionChanges(t *testing.T, db *sql.DB, c, publication string, admin, teacher, student []byte) {
	t.Helper()
	ctx := context.Background()
	exec := func(q string, args ...any) {
		t.Helper()
		if _, e := db.Exec(q, args...); e != nil {
			t.Fatal(e)
		}
	}
	uid := func() string {
		var id string
		if e := db.QueryRow("SELECT gen_random_uuid()::text").Scan(&id); e != nil {
			t.Fatal(e)
		}
		return id
	}
	exec("UPDATE memberships SET grants=grants||ARRAY['calendar.changes.view','calendar.changes.manage'] WHERE center=$1 AND account_id=(SELECT account_id FROM sessions WHERE token_hash=$2)", c, admin)
	var base string
	if e := db.QueryRow("SELECT s.id FROM calendar_published_sessions s WHERE s.center=$1 AND s.publication_id=$2 AND EXISTS(SELECT FROM calendar_published_instructors i WHERE i.center=s.center AND i.session_id=s.id) LIMIT 1", c, publication).Scan(&base); e != nil {
		t.Fatal(e)
	}
	clone := func(state string) string {
		t.Helper()
		id := uid()
		exec(`INSERT INTO calendar_published_sessions(center,id,publication_id,year_id,entry_id,offering_id,class_id,space_id,session_date,start_minute,end_minute,teaching_minutes,starts_at,ends_at,lesson_kind,snapshot,state) SELECT center,$3,publication_id,year_id,gen_random_uuid(),offering_id,class_id,space_id,session_date,start_minute,end_minute,teaching_minutes,starts_at,ends_at,lesson_kind,snapshot,$4 FROM calendar_published_sessions WHERE center=$1 AND id::text=$2`, c, base, id, state)
		exec("INSERT INTO calendar_published_instructors SELECT center,$3,year_id,instructor_id,account_id FROM calendar_published_instructors WHERE center=$1 AND session_id::text=$2", c, base, id)
		exec("INSERT INTO calendar_published_students SELECT p.center,$3,p.account_id FROM calendar_published_students p JOIN memberships m ON m.center=p.center AND m.account_id=p.account_id WHERE p.center=$1 AND p.session_id::text=$2 AND m.role='student' AND m.active", c, base, id)
		return id
	}
	id := clone("cancelled")
	s := ChangeService{Repository: Postgres{DB: db}}
	detail, e := s.Detail(ctx, admin, c, id, 1)
	if e != nil || !detail.Source.CanMakeup {
		t.Fatal(detail, e)
	}
	if _, e = s.Detail(ctx, student, c, id, 1); !errors.Is(e, access.Denied) {
		t.Fatal("student change audit", e)
	}
	if _, e = s.Detail(ctx, teacher, c, id, 1); !errors.Is(e, access.Denied) {
		t.Fatal("teacher change audit", e)
	}
	input := ChangeInput{Action: "makeup", ExpectedState: "cancelled", Date: detail.Source.Date, StartMinute: 540, SpaceID: detail.Source.SpaceID}
	report, e := s.Check(ctx, admin, c, id, input)
	if e != nil || !report.Feasible || report.Participants != 1 {
		t.Fatal(report, e)
	}
	unknown := input
	unknown.SpaceID = uid()
	if _, e = s.Check(ctx, admin, c, id, unknown); e == nil {
		t.Fatal("unknown space accepted")
	}
	command := ChangeCommand{ChangeInput: input, RequestID: uid(), Reason: "جبرانی جلسهٔ لغوشده"}
	first, e := s.Apply(ctx, admin, c, id, command)
	if e != nil || first.ReplacementID == "" {
		t.Fatal(first, e)
	}
	repeat, e := s.Apply(ctx, admin, c, id, command)
	if e != nil || repeat.ID != first.ID {
		t.Fatal(repeat, e)
	}
	altered := command
	altered.Reason = "محتوای متفاوت"
	if _, e = s.Apply(ctx, admin, c, id, altered); !errors.Is(e, Conflict) {
		t.Fatal("request identity", e)
	}
	secondTry := command
	secondTry.RequestID = uid()
	if _, e = s.Apply(ctx, admin, c, id, secondTry); e == nil {
		t.Fatal("duplicate makeup")
	}
	printed, e := (PublicationService{Repository: Postgres{DB: db}}).Print(ctx, admin, c, first.PublicationID)
	if e != nil || len(printed.Sessions) != 1 || printed.Sessions[0].ChangeKind != "makeup" || len(printed.Sessions[0].InstructorIDs) != 1 {
		t.Fatal(printed, e)
	}
	moved := ChangeCommand{RequestID: uid(), Reason: "جابجایی با حفظ استراحت", ChangeInput: ChangeInput{Action: "reschedule", ExpectedState: "scheduled", Date: input.Date, StartMinute: 600, SpaceID: input.SpaceID}}
	report, e = s.Check(ctx, admin, c, first.ReplacementID, moved.ChangeInput)
	if e != nil || !report.Feasible {
		t.Fatal("own overlapping reservation excluded", report, e)
	}
	next, e := s.Apply(ctx, admin, c, first.ReplacementID, moved)
	if e != nil {
		t.Fatal(next, e)
	}
	var old string
	var count int
	if e = db.QueryRow("SELECT state FROM calendar_published_sessions WHERE center=$1 AND id=$2", c, first.ReplacementID).Scan(&old); e != nil || old != "cancelled" {
		t.Fatal(old, e)
	}
	if e = db.QueryRow("SELECT count(*) FROM calendar_reservations WHERE center=$1 AND released_at IS NULL", c).Scan(&count); e != nil || count != 4 {
		t.Fatal(count, e)
	}
	var wg sync.WaitGroup
	results := make(chan SessionChange, 2)
	errs := make(chan error, 2)
	for i := 0; i < 2; i++ {
		cmd := moved
		cmd.RequestID = uid()
		cmd.StartMinute = 700 + i*20
		wg.Add(1)
		go func() {
			defer wg.Done()
			out, e := s.Apply(ctx, admin, c, next.ReplacementID, cmd)
			results <- out
			errs <- e
		}()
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
		t.Fatal("competing replacements", success)
	}
	leaf := ""
	for result := range results {
		if result.ReplacementID != "" {
			leaf = result.ReplacementID
		}
	}
	// A real conflicting booking must make the whole replacement roll back.
	other := clone("scheduled")
	exec("INSERT INTO calendar_reservations(center,session_id,kind,resource_key,starts_at,ends_at) SELECT center,$3,'space',space_id::text,(session_date+time '15:00') AT TIME ZONE 'Asia/Tehran',(session_date+time '17:15') AT TIME ZONE 'Asia/Tehran' FROM calendar_published_sessions WHERE center=$1 AND id::text=$2", c, base, other)
	conflict := moved
	conflict.RequestID = uid()
	conflict.StartMinute = 900
	report, e = s.Check(ctx, admin, c, leaf, conflict.ChangeInput)
	if e != nil || report.Feasible {
		t.Fatal(report, e)
	}
	if _, e = s.Apply(ctx, admin, c, leaf, conflict); e == nil {
		t.Fatal("conflicting replacement accepted")
	}
	if e = db.QueryRow("SELECT state FROM calendar_published_sessions WHERE center=$1 AND id=$2", c, leaf).Scan(&old); e != nil || old != "scheduled" {
		t.Fatal("rollback lost source", old, e)
	}
	exec("UPDATE calendar_published_sessions SET state='cancelled' WHERE center=$1 AND id=$2", c, other)
	exec("UPDATE calendar_reservations SET released_at=now() WHERE center=$1 AND session_id=$2", c, other)
	// Historical fixture models a finalized not-held session without changing runtime time.
	historical := uid()
	exec(`INSERT INTO calendar_published_sessions(center,id,publication_id,year_id,entry_id,offering_id,class_id,space_id,session_date,start_minute,end_minute,teaching_minutes,starts_at,ends_at,lesson_kind,snapshot) SELECT center,$3,publication_id,year_id,gen_random_uuid(),offering_id,class_id,space_id,current_date-2,start_minute,end_minute,teaching_minutes,now()-interval '2 days',now()-interval '2 days'+interval '135 minutes',lesson_kind,snapshot FROM calendar_published_sessions WHERE center=$1 AND id::text=$2`, c, base, historical)
	exec("INSERT INTO calendar_published_instructors SELECT center,$3,year_id,instructor_id,account_id FROM calendar_published_instructors WHERE center=$1 AND session_id::text=$2", c, base, historical)
	exec("INSERT INTO calendar_published_students SELECT p.center,$3,p.account_id FROM calendar_published_students p JOIN memberships m ON m.center=p.center AND m.account_id=p.account_id WHERE p.center=$1 AND p.session_id::text=$2 AND m.role='student' AND m.active", c, base, historical)
	exec("INSERT INTO attendance_registers(center,session_id,revision,state,outcome) VALUES($1,$2,1,'finalized','not_held')", c, historical)
	date, _ := time.Parse("2006-01-02", input.Date)
	makeup := command
	makeup.RequestID = uid()
	makeup.AttendanceRevision = 1
	makeup.ExpectedState = "scheduled"
	makeup.Date = date.AddDate(0, 0, 1).Format("2006-01-02")
	makeup.StartMinute = 600
	report, e = s.Check(ctx, admin, c, historical, makeup.ChangeInput)
	if e != nil || !report.Feasible {
		t.Fatal("not-held check", report, e)
	}
	if _, e = s.Apply(ctx, admin, c, historical, makeup); e != nil {
		t.Fatal("not-held replacement", e)
	}
	attendanceService := attendance.Service{Repository: attendance.Postgres{DB: db}}
	if _, e = attendanceService.Apply(ctx, admin, c, historical, attendance.Command{RequestID: uid(), ExpectedRevision: 1, Action: "reopen", Reason: "تغییر مبدأ بعد از جبرانی"}); e == nil {
		t.Fatal("linked source reopened")
	}
	cancel := ChangeCommand{RequestID: uid(), Reason: "لغو فقط این جلسه", ChangeInput: ChangeInput{Action: "cancel", ExpectedState: "scheduled"}}
	if _, e = s.Apply(ctx, admin, c, leaf, cancel); e != nil {
		t.Fatal(e)
	}
	if _, e = db.Exec("DELETE FROM calendar_session_changes WHERE center=$1", c); e == nil {
		t.Fatal("change history erased")
	}
	// All active future reservations are released before exercising historical identity guards.
	exec("UPDATE calendar_published_sessions SET state='cancelled' WHERE center=$1 AND state='scheduled' AND starts_at>now()", c)
	exec("UPDATE calendar_reservations SET released_at=now() WHERE center=$1 AND released_at IS NULL", c)
	var course string
	if e = db.QueryRow(`INSERT INTO education_catalog(center,kind,code,title,track_id) SELECT center,'course','identity-change','درس تازه',track_id FROM education_catalog WHERE center=$1 AND kind='course' LIMIT 1 RETURNING id`, c).Scan(&course); e != nil {
		t.Fatal(e)
	}
	if _, e = db.Exec("UPDATE education_offerings SET course_id=$2 WHERE center=$1", c, course); e == nil || !strings.Contains(e.Error(), "published offering identity") {
		t.Fatal("offering identity rewritten", e)
	}
	timezoneSource := clone("cancelled")
	exec("UPDATE centers SET timezone='Europe/Berlin' WHERE slug=$1", c)
	if _, e = s.Check(ctx, admin, c, timezoneSource, input); e == nil || !strings.Contains(e.Error(), "منطقه") {
		t.Fatal("timezone change silently accepted", e)
	}

}
