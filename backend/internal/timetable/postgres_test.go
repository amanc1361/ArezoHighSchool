package timetable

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

func TestVersionedBellPatterns(t *testing.T) {
	url := os.Getenv("AREZO_TEST_DATABASE_URL")
	if url == "" {
		t.Skip("requires independent database")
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
	c := "bells-" + uid()
	exec("INSERT INTO centers(slug,title,description,position) VALUES($1,'زنگ','',99)", c)
	users := []string{c + "-manager", c + "-viewer", c + "-student"}
	for i, u := range users {
		role := "teacher"
		if i == 2 {
			role = "student"
		}
		exec("INSERT INTO accounts(username,display_name,password_hash) VALUES($1,$1,'unused')", u)
		exec("INSERT INTO memberships(account_id,center,role) SELECT id,$2,$3 FROM accounts WHERE username=$1", u, c, role)
	}
	exec("UPDATE memberships SET grants=ARRAY['calendar.bells.manage','calendar.bells.delete'] WHERE center=$1 AND account_id=(SELECT id FROM accounts WHERE username=$2)", c, users[0])
	exec("UPDATE memberships SET grants=ARRAY['calendar.bells.view'] WHERE center=$1 AND account_id=(SELECT id FROM accounts WHERE username=$2)", c, users[1])
	session := func(u string) []byte {
		h := sha256.Sum256([]byte(uid()))
		exec("INSERT INTO sessions(token_hash,account_id,center,expires_at) SELECT $1,id,$2,now()+interval '1 hour' FROM accounts WHERE username=$3", h[:], c, u)
		return h[:]
	}
	h, vh, sh := session(users[0]), session(users[1]), session(users[2])
	v := fixture()
	v.YearID = uid()
	v.PeriodID = uid()
	exec("INSERT INTO education_years(center,id,title,starts_on,ends_on,unit_minutes) VALUES($1,$2,'سال','2080-01-01','2080-12-31',45)", c, v.YearID)
	exec("INSERT INTO education_periods(center,id,year_id,title,starts_on,ends_on) VALUES($1,$2,$3,'دوره','2080-01-01','2080-12-31')", c, v.PeriodID, v.YearID)
	s := Service{Postgres{db}}
	cmd := Command{RequestID: uid(), Reason: "تعریف ساعت‌بندی", Value: v}
	var wg sync.WaitGroup
	results := make(chan Record, 2)
	errs := make(chan error, 2)
	for range 2 {
		wg.Add(1)
		go func() { defer wg.Done(); r, e := s.Save(ctx, h, c, "", cmd); results <- r; errs <- e }()
	}
	wg.Wait()
	close(results)
	close(errs)
	for e := range errs {
		if e != nil {
			t.Fatal(e)
		}
	}
	var first Record
	for r := range results {
		if first.ID != "" && r.ID != first.ID {
			t.Fatal("idempotency duplicate")
		}
		first = r
	}
	listed, le := s.List(ctx, vh, c, Query{YearID: v.YearID})
	if le != nil || listed.Total != 1 || listed.Items[0].ID != first.ID {
		t.Fatal(listed, le)
	}
	if first.Revision != 1 {
		t.Fatal(first)
	}
	opts, e := s.Options(ctx, vh, c, "years", Query{YearID: v.YearID})
	if e != nil || len(opts.Items) != 1 || opts.Items[0].UnitMinutes != 45 {
		t.Fatal(opts, e)
	}
	if _, e = s.Save(ctx, vh, c, "", Command{RequestID: uid(), Reason: "denied", Value: v}); !errors.Is(e, access.Denied) {
		t.Fatal(e)
	}
	if _, e = s.Read(ctx, sh, c, first.ID); !errors.Is(e, access.Denied) {
		t.Fatal(e)
	}
	if _, e = s.Read(ctx, h, "academy", first.ID); !errors.Is(e, access.Denied) {
		t.Fatal(e)
	}
	v.Title = "ساعت‌بندی اصلاح‌شده"
	updated, e := s.Save(ctx, h, c, first.ID, Command{RequestID: uid(), ExpectedRevision: 1, Reason: "اصلاح عنوان", Value: v})
	if e != nil || updated.Revision != 2 {
		t.Fatal(updated, e)
	}
	if _, e = s.Save(ctx, h, c, first.ID, Command{RequestID: uid(), ExpectedRevision: 1, Reason: "ویرایش قدیمی", Value: v}); !errors.Is(e, Conflict) {
		t.Fatal(e)
	}
	replayed, e := s.Save(ctx, h, c, "", cmd)
	if e != nil || replayed.Title != updated.Title {
		t.Fatal(replayed, e)
	}
	history, e := s.History(ctx, vh, c, first.ID, 1)
	if e != nil || history.Total != 2 || history.Items[0].Before.Title != first.Title {
		t.Fatal(history, e)
	}
	if _, e = db.Exec("UPDATE education_periods SET starts_on='2080-02-01' WHERE center=$1 AND id=$2", c, v.PeriodID); e == nil {
		t.Fatal("period shrink accepted")
	}
	bad := v
	bad.StartsOn = "2079-12-31"
	if _, e = s.Save(ctx, h, c, "", Command{RequestID: uid(), Reason: "outside", Value: bad}); e == nil {
		t.Fatal("outside period accepted")
	}
	d := deletion.Service{DB: db}
	p, e := d.Preview(ctx, h, c, "bell-patterns", first.ID, "delete")
	if e != nil || !p.Allowed {
		t.Fatal(p, e)
	}
	if e = d.Apply(ctx, h, c, "bell-patterns", first.ID, "delete", deletion.Command{RequestID: uid(), Token: p.Token}); e != nil {
		t.Fatal(e)
	}
	if _, e = s.Read(ctx, h, c, first.ID); !errors.Is(e, Missing) {
		t.Fatal(e)
	}
	exec("UPDATE education_periods SET starts_on='2080-02-01' WHERE center=$1 AND id=$2", c, v.PeriodID)
	blocked, be := d.Preview(ctx, h, c, "bell-patterns", first.ID, "restore")
	if be != nil || blocked.Allowed {
		t.Fatal(blocked, be)
	}
	exec("UPDATE education_periods SET starts_on='2080-01-01' WHERE center=$1 AND id=$2", c, v.PeriodID)
	p, e = d.Preview(ctx, h, c, "bell-patterns", first.ID, "restore")
	if e != nil || !p.Allowed {
		t.Fatal(p, e)
	}
	if e = d.Apply(ctx, h, c, "bell-patterns", first.ID, "restore", deletion.Command{RequestID: uid(), Token: p.Token}); e != nil {
		t.Fatal(e)
	}
	restored, e := s.Read(ctx, h, c, first.ID)
	if e != nil || restored.Active {
		t.Fatal(restored, e)
	}
	history, e = s.History(ctx, h, c, first.ID, 1)
	if e != nil || history.Total != 4 {
		t.Fatal(history, e)
	}
}
