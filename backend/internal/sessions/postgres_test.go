package sessions

import (
	"arezo/internal/access"
	"arezo/internal/deletion"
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

func TestDraftFeasibility(t *testing.T) {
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
	c := "session-" + uid()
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
	exec("UPDATE memberships SET grants=ARRAY['calendar.drafts.manage','calendar.drafts.delete'] WHERE center=$1 AND account_id=(SELECT id FROM accounts WHERE username=$2)", c, users[0])
	exec("UPDATE memberships SET grants=ARRAY['calendar.drafts.view'] WHERE center=$1 AND account_id=(SELECT id FROM accounts WHERE username=$2)", c, users[1])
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
	profile, membership := uid(), uid()
	exec("INSERT INTO student_enrollments(center,id,year_id,account_id,track_id,grade_id,starts_on,ends_on,note) SELECT $1,$2,$3,id,$4,$5,'2080-01-01','2080-12-31','PRIVATE_STUDENT_NOTE' FROM accounts WHERE username=$6", c, profile, year, track, grade, users[3])
	exec("INSERT INTO student_class_memberships(center,id,year_id,enrollment_id,class_id,starts_on,ends_on) VALUES($1,$2,$3,$4,$5,'2080-01-01','2080-12-31')", c, membership, year, profile, cl)
	exec("INSERT INTO student_unit_selections(center,year_id,enrollment_id,membership_id,offering_id,starts_on,ends_on) VALUES($1,$2,$3,$4,$5,'2080-01-01','2080-12-31')", c, year, profile, membership, off)
	v := Input{YearID: year, OfferingID: off, SpaceID: room, Date: "2080-02-01", StartMinute: 480, EndMinute: 540, LessonKind: "theory", InstructorIDs: []string{instructor}, Enabled: true}
	check := func(id string, v Input) Report {
		t.Helper()
		r, e := s.Check(ctx, h, c, id, v)
		if e != nil {
			t.Fatal(e)
		}
		return r
	}
	has := func(r Report, code string) bool {
		for _, i := range r.Blockers {
			if i.Code == code {
				return true
			}
		}
		return false
	}
	r := check("", v)
	if !r.Feasible || r.Participants != 1 {
		t.Fatal("valid session", r)
	}
	save := func(id string, rev int, v Input) Detail {
		t.Helper()
		d, e := s.Save(ctx, h, c, id, Command{RequestID: uid(), ExpectedRevision: rev, Reason: "تنظیم برنامه", Value: v})
		if e != nil {
			t.Fatal(e)
		}
		return d
	}
	first := save("", 0, v)
	if !first.Report.Feasible {
		t.Fatal(first.Report)
	}
	if r = check(first.Draft.ID, v); !r.Feasible {
		t.Fatal("self conflict", r)
	}
	next := v
	next.StartMinute = 540
	next.EndMinute = 600
	if r = check("", next); !r.Feasible {
		t.Fatal("adjacent sessions", r)
	}
	next.StartMinute = 500
	next.EndMinute = 560
	r = check("", next)
	for _, code := range []string{"overlap.space", "overlap.class", "overlap.instructor", "overlap.student"} {
		if !has(r, code) {
			t.Fatal("missing conflict", code, r)
		}
	}
	second := save("", 0, next)
	if second.Report.Feasible {
		t.Fatal("infeasible draft became feasible")
	}
	next.StartMinute = 600
	next.EndMinute = 720
	r = check("", next)
	if !has(r, "instructor.daily") {
		t.Fatal("daily limit", r)
	}
	next = v
	next.StartMinute = 420
	next.EndMinute = 480
	if r = check("", next); !has(r, "instructor.unavailable") {
		t.Fatal("availability", r)
	}
	exec("UPDATE education_instructors SET exceptions='[{\"date\":\"2080-02-01\",\"reason\":\"مرخصی\",\"ranges\":[]}]' WHERE center=$1 AND id=$2", c, instructor)
	if r = check(first.Draft.ID, v); !has(r, "instructor.unavailable") {
		t.Fatal("exception did not replace week", r)
	}
	exec("UPDATE education_instructors SET exceptions='[]' WHERE center=$1 AND id=$2", c, instructor)
	exec("UPDATE education_space_equipment SET quantity=1 WHERE center=$1 AND space_id=$2", c, room)
	if r = check(first.Draft.ID, v); !has(r, "equipment.insufficient") {
		t.Fatal("changed equipment", r)
	}
	exec("UPDATE education_space_equipment SET quantity=20 WHERE center=$1 AND space_id=$2", c, room)
	exec("INSERT INTO calendar_blackouts(center,year_id,title,scope,starts_on,ends_on,start_minute,end_minute,reason) VALUES($1,$2,'تعطیلی','center','2080-02-01','2080-02-01',480,540,'آزمون محدودیت')", c, year)
	if r = check(first.Draft.ID, v); !has(r, "blackout") {
		t.Fatal("blackout ignored", r)
	}
	exec("UPDATE calendar_blackouts SET active=false WHERE center=$1", c)
	if _, e = s.Check(ctx, sh, c, "", v); !errors.Is(e, access.Denied) {
		t.Fatal("student report leak", e)
	}
	if _, e = s.Read(ctx, sh, c, first.Draft.ID); !errors.Is(e, access.Denied) {
		t.Fatal("student draft leak", e)
	}
	if _, e = s.Save(ctx, vh, c, "", Command{RequestID: uid(), Reason: "تغییر", Value: v}); !errors.Is(e, access.Denied) {
		t.Fatal("read only write", e)
	}
	if _, e = s.Read(ctx, h, "school", first.Draft.ID); !errors.Is(e, access.Denied) {
		t.Fatal("cross center", e)
	}
	opts, e := s.Options(ctx, vh, c, Query{Kind: "offerings", YearID: year})
	if e != nil || opts.Total != 1 || opts.Items[0].PreferredSpaceID != room {
		t.Fatal("offering option", opts, e)
	}
	changed := v
	changed.Note = "اصلاح یادداشت"
	first = save(first.Draft.ID, first.Draft.Revision, changed)
	if _, e = s.Save(ctx, h, c, first.Draft.ID, Command{RequestID: uid(), ExpectedRevision: 1, Reason: "تغییر قدیمی", Value: v}); !errors.Is(e, Conflict) {
		t.Fatal("stale update", e)
	}
	history, e := s.History(ctx, vh, c, first.Draft.ID, 1)
	if e != nil || history.Total != 2 || history.Items[0].Before.Note != "" || history.Items[0].After.Note != "اصلاح یادداشت" {
		t.Fatal("audit", history, e)
	}
	cmd := Command{RequestID: uid(), Reason: "ایجاد هم‌زمان", Value: v}
	cmd.Value.Date = "2080-02-10"
	var wg sync.WaitGroup
	results := make([]Detail, 2)
	errs := make([]error, 2)
	for i := range results {
		wg.Add(1)
		go func(i int) { defer wg.Done(); results[i], errs[i] = s.Save(ctx, h, c, "", cmd) }(i)
	}
	wg.Wait()
	if errs[0] != nil || errs[1] != nil || results[0].Draft.ID != results[1].Draft.ID {
		t.Fatal("idempotency", results, errs)
	}
	d := deletion.Service{DB: db}
	p, e := d.Preview(ctx, h, c, "session-drafts", second.Draft.ID, "delete")
	if e != nil || !p.Allowed {
		t.Fatal(p, e)
	}
	if e = d.Apply(ctx, h, c, "session-drafts", second.Draft.ID, "delete", deletion.Command{RequestID: uid(), Token: p.Token}); e != nil {
		t.Fatal(e)
	}
	p, e = d.Preview(ctx, h, c, "session-drafts", second.Draft.ID, "restore")
	if e != nil || !p.Allowed {
		t.Fatal(p, e)
	}
	if e = d.Apply(ctx, h, c, "session-drafts", second.Draft.ID, "restore", deletion.Command{RequestID: uid(), Token: p.Token}); e != nil {
		t.Fatal(e)
	}
	restored, e := s.Read(ctx, h, c, second.Draft.ID)
	if e != nil || restored.Draft.Enabled {
		t.Fatal("restore participates", restored, e)
	}
	// Dates are based on enrollment validity at the session date, not the current day.
	exec("UPDATE student_unit_selections SET ends_on='2080-01-31' WHERE center=$1", c)
	if r = check(first.Draft.ID, v); r.Participants != 0 {
		t.Fatal("expired selection", r)
	}
	base, _ := time.Parse("2006-01-02", v.Date)
	weekday := (int(base.Weekday()) + 1) % 7
	otherDay := 3
	if weekday == otherDay {
		otherDay = 4
	}
	extra := v
	extra.Date = base.AddDate(0, 0, otherDay-weekday).Format("2006-01-02")
	extra.EndMinute = 600
	save("", 0, extra)
	weeklyCandidate := v
	weeklyCandidate.EndMinute = 600
	if r = check("", weeklyCandidate); !has(r, "instructor.weekly") {
		t.Fatal("weekly limit", r)
	}
	exec("UPDATE education_offerings SET theory_minutes=30 WHERE center=$1 AND id=$2", c, off)
	if r = check(first.Draft.ID, v); !has(r, "hours.exceeded") {
		t.Fatal("approved hours", r)
	}
}
