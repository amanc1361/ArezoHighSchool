package weekly

import (
	"arezo/internal/access"
	"arezo/internal/attendance"
	"arezo/internal/timetable"
	"arezo/migrations"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"
)

func TestWorkshopEighteenThreeTeachers(t *testing.T) { workshopScenario(t, false) }

func workshopScenario(t *testing.T, browserFixture bool) {
	url := os.Getenv("AREZO_TEST_DATABASE_URL")
	if url == "" {
		t.Skip("requires isolated database")
	}

	periodStart, periodEnd := "2080-01-01", "2080-12-31"
	if browserFixture {
		loc, e := time.LoadLocation("Asia/Tehran")
		if e != nil {
			t.Fatal(e)
		}
		beginning := time.Now().In(loc).AddDate(0, 0, -30)
		periodStart, periodEnd = beginning.Format("2006-01-02"), beginning.AddDate(1, 0, 0).Format("2006-01-02")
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
		q = strings.ReplaceAll(strings.ReplaceAll(q, "2080-01-01", periodStart), "2080-12-31", periodEnd)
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
	c := "workshop-" + uid()
	exec("INSERT INTO centers(slug,title,description,position) VALUES($1,'جلسات','',99)", c)
	users := []string{c + "-admin", c + "-viewer", c + "-teacher", c + "-student"}
	for i, user := range users {
		role := "teacher"
		if i == 3 {
			role = "student"
		}
		exec("INSERT INTO accounts(username,display_name,password_hash) VALUES($1,$2,crypt('Arezo-demo-1405',gen_salt('bf',10)))", user, []string{"مدیر آزمایشی کارگاه", "ناظر آزمایشی", "دبیر اول کارگاه", "هنرجوی آزمایشی 1"}[i])
		exec("INSERT INTO memberships(account_id,center,role) SELECT id,$2,$3 FROM accounts WHERE username=$1", user, c, role)
	}
	exec("UPDATE memberships SET grants=ARRAY['calendar.weekly.manage','calendar.weekly.delete'] WHERE center=$1 AND account_id=(SELECT id FROM accounts WHERE username=$2)", c, users[0])
	exec("UPDATE memberships SET grants=ARRAY['calendar.weekly.view'] WHERE center=$1 AND account_id=(SELECT id FROM accounts WHERE username=$2)", c, users[1])
	session := func(user string) []byte {
		h := sha256.Sum256([]byte(uid()))
		exec("INSERT INTO sessions(token_hash,account_id,center,expires_at) SELECT $1,id,$2,now()+interval '1 hour' FROM accounts WHERE username=$3", h[:], c, user)
		return h[:]
	}
	h, teacherHash := session(users[0]), session(users[2])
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
	exec("INSERT INTO education_offerings(center,id,year_id,period_id,class_id,course_id,title,capacity,theory_minutes,practical_minutes,session_minutes,space_kind_id,preferred_space_id) VALUES($1,$2,$3,$4,$5,$6,'ارائه جلسه',20,1200,600,ARRAY[60,120,180],$7,$8)", c, off, year, period, cl, course, kind, room)
	exec("INSERT INTO education_offering_equipment(center,offering_id,equipment_id,quantity) VALUES($1,$2,$3,20)", c, off, equipment)
	availability := []map[string]int{}
	for day := 0; day < 7; day++ {
		availability = append(availability, map[string]int{"day": day, "start": 480, "end": 1080})
	}
	raw, _ := json.Marshal(availability)
	exec("INSERT INTO education_instructors(center,id,year_id,account_id,daily_minutes,weekly_minutes,availability) SELECT $1,$2,$3,id,240,600,$4 FROM accounts WHERE username=$5", c, instructor, year, string(raw), users[2])
	exec("INSERT INTO education_instructor_courses(center,instructor_id,course_id) VALUES($1,$2,$3)", c, instructor, course)
	exec("INSERT INTO education_offering_instructors VALUES($1,$2,$3,$4)", c, off, year, instructor)

	instructors := []string{instructor}
	for n := 0; n < 2; n++ {
		user := c + "-coteacher-" + strconv.Itoa(n)
		id := uid()
		exec("INSERT INTO accounts(username,display_name,password_hash) VALUES($1,$2,crypt('Arezo-demo-1405',gen_salt('bf',10)))", user, []string{"دبیر دوم کارگاه", "دبیر سوم کارگاه"}[n])
		exec("INSERT INTO memberships(account_id,center,role) SELECT id,$2,'teacher' FROM accounts WHERE username=$1", user, c)
		exec("INSERT INTO education_instructors(center,id,year_id,account_id,daily_minutes,weekly_minutes,availability) SELECT $1,$2,$3,id,240,600,$4 FROM accounts WHERE username=$5", c, id, year, string(raw), user)
		exec("INSERT INTO education_instructor_courses VALUES($1,$2,$3)", c, id, course)
		exec("INSERT INTO education_offering_instructors VALUES($1,$2,$3,$4)", c, off, year, id)
		instructors = append(instructors, id)
	}
	shift, sat, sun, mon, brk, second := uid(), uid(), uid(), uid(), uid(), uid()
	bells := timetable.Service{Repository: timetable.Postgres{DB: db}}
	exec("UPDATE memberships SET grants=array_append(grants,'calendar.bells.manage') WHERE center=$1 AND account_id=(SELECT id FROM accounts WHERE username=$2)", c, users[0])
	pattern, e := bells.Save(ctx, h, c, "", timetable.Command{RequestID: uid(), Reason: "تعریف زنگ", Value: timetable.Input{YearID: year, PeriodID: period, Title: "ساعت‌بندی", StartsOn: periodStart, EndsOn: periodEnd, Active: true, Shifts: []timetable.Shift{{ID: shift, Title: "صبح"}}, Slots: []timetable.Slot{{ID: sat, ShiftID: shift, Weekday: 6, Title: "اول", Kind: "teaching", StartMinute: 480, EndMinute: 540}, {ID: brk, ShiftID: shift, Weekday: 6, Title: "استراحت", Kind: "break", StartMinute: 540, EndMinute: 555}, {ID: second, ShiftID: shift, Weekday: 6, Title: "دوم", Kind: "teaching", StartMinute: 555, EndMinute: 675}, {ID: sun, ShiftID: shift, Weekday: 0, Title: "اول", Kind: "teaching", StartMinute: 480, EndMinute: 540}, {ID: mon, ShiftID: shift, Weekday: 1, Title: "اول", Kind: "teaching", StartMinute: 480, EndMinute: 540}}}})
	if e != nil {
		t.Fatal(e)
	}
	first := time.Date(2080, 1, 1, 0, 0, 0, 0, time.UTC)
	if browserFixture {
		loc, _ := time.LoadLocation("Asia/Tehran")
		today := time.Now().In(loc)
		first = time.Date(today.Year(), today.Month(), today.Day(), 0, 0, 0, 0, loc).AddDate(0, 0, 1)
	}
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

	for n := 1; n < 18; n++ {
		user := c + "-student-" + strconv.Itoa(n)
		profile, member := uid(), uid()
		exec("INSERT INTO accounts(username,display_name,password_hash) VALUES($1,$2,'unused')", user, "هنرجوی آزمایشی "+strconv.Itoa(n+1))
		exec("INSERT INTO memberships(account_id,center,role) SELECT id,$2,'student' FROM accounts WHERE username=$1", user, c)
		exec("INSERT INTO student_enrollments(center,id,year_id,account_id,track_id,grade_id,starts_on,ends_on) SELECT $1,$2,$3,id,$4,$5,'2080-01-01','2080-12-31' FROM accounts WHERE username=$6", c, profile, year, track, grade, user)
		exec("INSERT INTO student_class_memberships(center,id,year_id,enrollment_id,class_id,starts_on,ends_on) VALUES($1,$2,$3,$4,$5,'2080-01-01','2080-12-31')", c, member, year, profile, cl)
		exec("INSERT INTO student_unit_selections(center,year_id,enrollment_id,membership_id,offering_id,starts_on,ends_on) VALUES($1,$2,$3,$4,$5,'2080-01-01','2080-12-31')", c, year, profile, member, off)
	}
	v := Input{YearID: year, PatternID: pattern.ID, Title: "نسخهٔ قطعی", ClassIDs: []string{cl}, Goals: []Goal{}, Entries: []Entry{{ID: uid(), ClassID: cl, OfferingID: off, SpaceID: room, SlotIDs: []string{sat, second}, InstructorIDs: instructors, LessonKind: "theory"}}, Active: true}
	saved, e := s.Save(ctx, h, c, "", Command{RequestID: uid(), Reason: "ثبت", Value: v})
	if e != nil {
		t.Fatal(e)
	}

	pub := PublicationService{Repository: Postgres{DB: db}}
	prep, e := pub.Prepare(ctx, h, c, saved.Record.ID, PreviewQuery{ExpectedRevision: 1, StartsOn: start, EndsOn: end, Page: 1})
	if e != nil || prep.BlockerCount != 0 || prep.Sessions != 1 || prep.TeachingMinutes != 180 {
		t.Fatal("workshop prepare", prep, e)
	}
	published, e := pub.Publish(ctx, h, c, PublishCommand{RequestID: uid(), Token: prep.Token, Reason: "پذیرش کارگاه ۱۸نفره و سه دبیر"})
	if e != nil {
		t.Fatal(e)
	}
	detail, e := pub.Published(ctx, h, c, published.ID, 1)
	if e != nil || detail.Sessions.Total != 1 {
		t.Fatal(detail, e)
	}
	id := detail.Sessions.Items[0].ID
	var begins, finishes time.Time
	if e = db.QueryRow("SELECT starts_at,ends_at FROM calendar_published_sessions WHERE center=$1 AND id=$2", c, id).Scan(&begins, &finishes); e != nil {
		t.Fatal(e)
	}
	if finishes.Sub(begins) != 195*time.Minute {
		t.Fatal("break should reserve the continuous 195-minute window")
	}
	var teaching, teacherMinutes, teachers, students, rooms int
	if e = db.QueryRow(`SELECT s.teaching_minutes,(SELECT count(*) FROM calendar_published_instructors i WHERE i.center=s.center AND i.session_id=s.id)*s.teaching_minutes,(SELECT count(*) FROM calendar_published_instructors i WHERE i.center=s.center AND i.session_id=s.id),(SELECT count(*) FROM calendar_published_students p WHERE p.center=s.center AND p.session_id=s.id),(SELECT count(*) FROM calendar_reservations r WHERE r.center=s.center AND r.session_id=s.id AND r.kind='space') FROM calendar_published_sessions s WHERE s.center=$1 AND s.id=$2`, c, id).Scan(&teaching, &teacherMinutes, &teachers, &students, &rooms); e != nil || teaching != 180 || teacherMinutes != 540 || teachers != 3 || students != 18 || rooms != 1 {
		t.Fatal("resource multiplication", teaching, teacherMinutes, teachers, students, rooms, e)
	}

	for kind, want := range map[string]int{"class": 1, "space": 1, "instructor": 3, "student": 18} {
		var count, shortest, longest int
		if e = db.QueryRow("SELECT count(*),min(extract(epoch FROM ends_at-starts_at)/60)::int,max(extract(epoch FROM ends_at-starts_at)/60)::int FROM calendar_reservations WHERE center=$1 AND session_id=$2 AND kind=$3 AND released_at IS NULL", c, id, kind).Scan(&count, &shortest, &longest); e != nil || count != want || shortest != 195 || longest != 195 {
			t.Fatal("continuous resource reservations", kind, count, shortest, longest, e)
		}
	}
	coTeacherHash := session(c + "-coteacher-0")
	studentHash := session(users[3])
	exec("UPDATE memberships SET grants=grants||ARRAY['attendance.view','attendance.manage','attendance.reopen'] WHERE center=$1 AND account_id=(SELECT account_id FROM sessions WHERE token_hash=$2)", c, h)

	if browserFixture {
		seedWorkshopBrowserSession(t, db, c, id, users[0], users[2], c+"-coteacher-0", users[3])
		return
	}
	clock := begins.Add(time.Minute)
	att := attendance.Service{Repository: attendance.Postgres{DB: db, Now: func() time.Time { return clock }}}
	if _, e = att.Detail(ctx, studentHash, c, id, "", 1, 1); !errors.Is(e, access.Denied) {
		t.Fatal("student roster exposure", e)
	}
	register, e := att.Detail(ctx, teacherHash, c, id, "", 1, 1)
	if e != nil || register.Students.Total != 18 || len(register.Session.Teachers) != 3 {
		t.Fatal(register, e)
	}
	marks := []attendance.Mark{}
	for n, row := range register.Students.Items {
		status := "present"
		late := 0
		if n == 0 {
			status = "absent"
		}
		if n == 1 {
			status = "late"
			late = 7
		}
		if n == 2 {
			status = "excused"
		}
		marks = append(marks, attendance.Mark{AccountID: row.AccountID, Status: status, LateMinutes: late})
	}
	// The repository canonicalizes command order; retain the intended learner identity.
	lateAccount := marks[1].AccountID
	cmd := attendance.Command{RequestID: uid(), Action: "save", Marks: marks}
	if revision, e := att.Apply(ctx, teacherHash, c, id, cmd); e != nil || revision != 1 {
		t.Fatal("batch eighteen", revision, e)
	}
	if revision, e := att.Apply(ctx, teacherHash, c, id, cmd); e != nil || revision != 1 {
		t.Fatal("replay duplicated attendance", revision, e)
	}
	other, err := att.Detail(ctx, coTeacherHash, c, id, "", 1, 1)
	if err != nil || other.Session.CanRecord || other.Session.LeadID == "" {
		t.Fatal("expected read-only co-teacher", err)
	}
	denied := cmd
	denied.RequestID = uid()
	denied.ExpectedRevision = 1
	if _, err = att.Apply(ctx, coTeacherHash, c, id, denied); !errors.Is(err, access.Denied) {
		t.Fatal("co-teacher wrote owned register", err)
	}
	var wg sync.WaitGroup
	results := make(chan error, 2)
	for n := 0; n < 2; n++ {
		request := attendance.Command{RequestID: uid(), ExpectedRevision: 1, Action: "save", Marks: []attendance.Mark{{AccountID: lateAccount, Status: "late", LateMinutes: 8 + n}}}
		actor := teacherHash
		if n == 1 {
			actor = h
		}
		wg.Add(1)
		go func() { defer wg.Done(); _, e := att.Apply(ctx, actor, c, id, request); results <- e }()
	}
	wg.Wait()
	close(results)
	success := 0
	for e := range results {
		if e == nil {
			success++
		} else if !errors.Is(e, attendance.Conflict) {
			t.Fatal(e)
		}
	}
	if success != 1 {
		t.Fatal("concurrent saves", success)
	}
	verifyLiveNotification := prepareWorkshopNotification(t, db, h, c, id)
	clock = finishes.Add(time.Minute)
	finalizeCommand := attendance.Command{RequestID: uid(), ExpectedRevision: 2, Action: "finalize", Outcome: "held", Reason: "برگزاری کارگاه با ۱۸ سابقه حضور"}
	if revision, e := att.Apply(ctx, teacherHash, c, id, finalizeCommand); e != nil || revision != 3 {
		t.Fatal("finalize", revision, e)
	}
	register, e = att.Detail(ctx, h, c, id, "", 1, 1)
	if e != nil || register.Session.Marked != 18 || register.Session.RegisterState != "finalized" || register.Session.Outcome != "held" || register.Session.Revision != 3 {
		t.Fatal(register, e)
	}

	counts := map[string]int{}
	for _, row := range register.Students.Items {
		counts[row.Status]++
		if row.Status == "late" && row.LateMinutes != 8 && row.LateMinutes != 9 {
			t.Fatal("winning teacher change lost", row)
		}
	}
	if counts["present"] != 15 || counts["absent"] != 1 || counts["late"] != 1 || counts["excused"] != 1 || register.Events.Total != 3 {
		t.Fatal("final status distribution and audit", counts, register.Events.Total)
	}
	var count, held int
	if e = db.QueryRow("SELECT count(*) FROM attendance_marks WHERE center=$1 AND session_id=$2", c, id).Scan(&count); e != nil || count != 18 {
		t.Fatal("one mark per student", count, e)
	}
	if e = db.QueryRow(`SELECT sum(s.teaching_minutes) FROM calendar_published_sessions s JOIN attendance_registers r ON r.center=s.center AND r.session_id=s.id WHERE s.center=$1 AND s.id=$2 AND r.state='finalized' AND r.outcome='held'`, c, id).Scan(&held); e != nil || held != 180 {
		t.Fatal("absence or coteaching changed course progress", held, e)
	}
	t.Run("notification delivery channels", verifyLiveNotification)
	t.Run("notification event atomicity", func(t *testing.T) {
		verifyWorkshopNotification(t, db, att, teacherHash, c, id, finalizeCommand)
	})
	if output := os.Getenv("AREZO_WORKSHOP_FIXTURE_FILE"); output != "" {
		if !filepath.IsAbs(output) || filepath.Dir(output) != "/tmp" {
			t.Fatal("fixture output must be directly under /tmp")
		}
		raw, _ := json.Marshal(map[string]any{"searchName": "هنرجوی آزمایشی 18", "center": c, "user": users[0], "teacher": users[2], "sessionId": id, "publicationId": published.ID, "teachingMinutes": teaching, "teacherMinutes": teacherMinutes, "students": students, "year": year})
		if e = os.WriteFile(output, raw, 0600); e != nil {
			t.Fatal(e)
		}
	}
}
