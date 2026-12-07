package calendar

import (
	"arezo/internal/access"
	"arezo/internal/deletion"
	"arezo/migrations"
	"context"
	"crypto/sha256"
	"database/sql"
	"errors"
	"os"
	"sync"
	"testing"
)

func TestBlackouts(t *testing.T) {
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
	c := "calendar-" + uid()
	exec("INSERT INTO centers(slug,title,description,position) VALUES($1,'تقویم','',99)", c)
	admin, viewer, teacher, student := c+"-admin", c+"-viewer", c+"-teacher", c+"-student"
	for i, user := range []string{admin, viewer, teacher, student} {
		role := "teacher"
		if i == 3 {
			role = "student"
		}
		exec("INSERT INTO accounts(username,display_name,password_hash) VALUES($1,$1,'unused')", user)
		exec("INSERT INTO memberships(account_id,center,role) SELECT id,$2,$3 FROM accounts WHERE username=$1", user, c, role)
	}
	exec("UPDATE memberships SET grants=ARRAY['calendar.constraints.manage','calendar.constraints.delete'] WHERE center=$1 AND account_id=(SELECT id FROM accounts WHERE username=$2)", c, admin)
	exec("UPDATE memberships SET grants=ARRAY['calendar.constraints.view'] WHERE center=$1 AND account_id=(SELECT id FROM accounts WHERE username=$2)", c, viewer)
	session := func(user string) []byte {
		h := sha256.Sum256([]byte(uid()))
		exec("INSERT INTO sessions(token_hash,account_id,center,expires_at) SELECT $1,id,$2,now()+interval '1 hour' FROM accounts WHERE username=$3", h[:], c, user)
		return h[:]
	}
	h, vh, sh := session(admin), session(viewer), session(student)
	s := Service{Repository: Postgres{db}}
	year, kind, space, instructor := uid(), uid(), uid(), uid()
	exec("INSERT INTO education_years(center,id,title,starts_on,ends_on,unit_minutes) VALUES($1,$2,'سال تقویم','2080-01-01','2080-12-31',60)", c, year)
	exec("INSERT INTO education_resource_definitions(center,id,kind,code,title) VALUES($1,$2,'space-type','r','نوع')", c, kind)
	exec("INSERT INTO education_spaces(center,id,kind_id,code,title,capacity) VALUES($1,$2,$3,'r','کارگاه',20)", c, space, kind)
	exec("INSERT INTO education_instructors(center,id,year_id,account_id,daily_minutes,weekly_minutes,availability) SELECT $1,$2,$3,id,180,600,'[]' FROM accounts WHERE username=$4", c, instructor, year, teacher)
	input := Input{YearID: year, Title: "تعمیر کارگاه", Scope: "space", ResourceID: space, StartsOn: "2080-02-01", EndsOn: "2080-02-03", StartMinute: 480, EndMinute: 600, Reason: "تعمیر تجهیزات", Active: true}
	save := func(id string, rev int, v Input) Record {
		t.Helper()
		r, e := s.Save(ctx, h, c, id, Command{RequestID: uid(), ExpectedRevision: rev, Value: v})
		if e != nil {
			t.Fatal(e)
		}
		return r
	}
	first := save("", 0, input)
	window := Window{YearID: year, Date: input.StartsOn, StartMinute: 600, EndMinute: 660, SpaceID: space, InstructorIDs: []string{instructor}}
	check := func(w Window, n int) {
		t.Helper()
		v, e := s.Check(ctx, h, c, w)
		if e != nil || len(v) != n {
			t.Fatal("window", w, v, e)
		}
	}
	check(window, 0)
	window.StartMinute = 599
	check(window, 1)
	window.Date = input.EndsOn
	check(window, 1)
	window.Date = "2080-02-04"
	check(window, 0)
	window.Date = input.StartsOn
	window.SpaceID = uid()
	check(window, 0)
	window.SpaceID = space
	all := input
	all.Scope = "center"
	all.ResourceID = ""
	all.Title = "تعطیلی مرکز"
	all.StartMinute = 0
	all.EndMinute = 1440
	center := save("", 0, all)
	check(window, 2)
	teacherInput := input
	teacherInput.Scope = "instructor"
	teacherInput.ResourceID = instructor
	teacherInput.Title = "مسدودی دبیر"
	save("", 0, teacherInput)
	check(window, 3)
	if _, e = s.List(ctx, sh, c, Query{YearID: year}); !errors.Is(e, access.Denied) {
		t.Fatal("student enumeration", e)
	}
	if _, e = s.Save(ctx, vh, c, "", Command{RequestID: uid(), Value: input}); !errors.Is(e, access.Denied) {
		t.Fatal("viewer mutation", e)
	}
	if _, e = s.List(ctx, h, "school", Query{YearID: year}); !errors.Is(e, access.Denied) {
		t.Fatal("center boundary", e)
	}
	list, e := s.List(ctx, vh, c, Query{YearID: year, Scope: "space", Date: "2080-02-02", Search: "تعمير"})
	if e != nil || list.Total != 1 {
		t.Fatal("search/filter", list, e)
	}
	opts, e := s.Options(ctx, h, c, "instructor", Query{YearID: year})
	if e != nil || opts.Total != 1 {
		t.Fatal("instructor options", opts, e)
	}
	years, e := s.Options(ctx, h, c, "years", Query{})
	if e != nil || years.Total != 1 || years.Items[0].StartsOn != "2080-01-01" {
		t.Fatal("independent years permission", years, e)
	}
	input.Reason = "ویرایش زمان"
	input.EndMinute = 610
	first = save(first.ID, first.Revision, input)
	if _, e = s.Save(ctx, h, c, first.ID, Command{RequestID: uid(), ExpectedRevision: 1, Value: input}); !errors.Is(e, Conflict) {
		t.Fatal("lost update", e)
	}
	history, e := s.History(ctx, vh, c, first.ID, 1)
	if e != nil || history.Total != 2 || history.Items[0].Before.EndMinute != 600 || history.Items[0].After.EndMinute != 610 {
		t.Fatal("before after audit", history, e)
	}
	bad := input
	bad.StartsOn = "2079-12-31"
	if _, e = s.Save(ctx, h, c, "", Command{RequestID: uid(), Value: bad}); e == nil {
		t.Fatal("outside year")
	}
	bad = input
	bad.YearID = uid()
	if _, e = s.Save(ctx, h, c, "", Command{RequestID: uid(), Value: bad}); e == nil {
		t.Fatal("foreign year")
	}
	if _, e = db.Exec("UPDATE education_years SET starts_on='2080-03-01' WHERE center=$1 AND id=$2", c, year); e == nil {
		t.Fatal("year excluded existing constraints")
	}
	// Same request racing twice creates one record and returns its current state.
	cmd := Command{RequestID: uid(), Value: input}
	var wg sync.WaitGroup
	results := make([]Record, 2)
	errs := make([]error, 2)
	for i := range results {
		wg.Add(1)
		go func(i int) { defer wg.Done(); results[i], errs[i] = s.Save(ctx, h, c, "", cmd) }(i)
	}
	wg.Wait()
	if errs[0] != nil || errs[1] != nil || results[0].ID != results[1].ID {
		t.Fatal("duplicate request", results, errs)
	}
	v := results[0]
	changed := v.Input
	changed.Active = false
	changed.Reason = "غیرفعال‌کردن"
	v = save(v.ID, v.Revision, changed)
	replay, e := s.Save(ctx, h, c, "", cmd)
	if e != nil || replay.Active || replay.Revision != v.Revision {
		t.Fatal("old request reactivated", replay, e)
	}
	d := deletion.Service{DB: db}
	p, e := d.Preview(ctx, h, c, "calendar-blackouts", center.ID, "delete")
	if e != nil || !p.Allowed {
		t.Fatal(p, e)
	}
	if e = d.Apply(ctx, h, c, "calendar-blackouts", center.ID, "delete", deletion.Command{RequestID: uid(), Token: p.Token}); e != nil {
		t.Fatal(e)
	}
	check(window, 2)
	p, e = d.Preview(ctx, h, c, "calendar-blackouts", center.ID, "restore")
	if e != nil || !p.Allowed {
		t.Fatal(p, e)
	}
	if e = d.Apply(ctx, h, c, "calendar-blackouts", center.ID, "restore", deletion.Command{RequestID: uid(), Token: p.Token}); e != nil {
		t.Fatal(e)
	}
	check(window, 2)
	history, e = s.History(ctx, h, c, center.ID, 1)
	if e != nil || history.Total != 3 || history.Items[0].Action != "restore" {
		t.Fatal("deletion history", history, e)
	}
}
