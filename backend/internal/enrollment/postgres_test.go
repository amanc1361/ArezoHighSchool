package enrollment_test

import (
	"arezo/internal/access"
	"arezo/internal/deletion"
	e "arezo/internal/enrollment"
	"arezo/migrations"
	"context"
	"crypto/sha256"
	"database/sql"
	"errors"
	_ "github.com/lib/pq"
	"os"
	"sync"
	"testing"
)

func TestAnnualEnrollmentCapacityAndHistory(t *testing.T) {
	url := os.Getenv("AREZO_TEST_DATABASE_URL")
	if url == "" {
		t.Skip("requires isolated database")
	}
	ctx := context.Background()
	db, err := sql.Open("postgres", url)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if err = migrations.Apply(ctx, db, true); err != nil {
		t.Fatal(err)
	}
	exec := func(q string, args ...any) {
		t.Helper()
		if _, err = db.Exec(q, args...); err != nil {
			t.Fatal(err)
		}
	}
	uid := func() string {
		t.Helper()
		var v string
		if x := db.QueryRow("SELECT gen_random_uuid()::text").Scan(&v); x != nil {
			t.Fatal(x)
		}
		return v
	}
	c := "enr-" + uid()
	admin, viewer := c+"-admin", c+"-view"
	students := []string{c + "-one", c + "-two", c + "-three"}
	exec("INSERT INTO centers(slug,title,description,position) VALUES($1,'مرکز ثبت‌نام','',99)", c)
	for _, u := range append([]string{admin, viewer}, students...) {
		exec("INSERT INTO accounts(username,display_name,password_hash) VALUES($1,$1,'unused')", u)
		role := "student"
		if u == admin || u == viewer {
			role = "teacher"
		}
		exec("INSERT INTO memberships(account_id,center,role) SELECT id,$2,$3 FROM accounts WHERE username=$1", u, c, role)
	}
	exec("UPDATE memberships SET grants=ARRAY['enrollment.manage','enrollment.delete'] WHERE center=$1 AND account_id=(SELECT id FROM accounts WHERE username=$2)", c, admin)
	exec("UPDATE memberships SET grants=ARRAY['enrollment.view'] WHERE center=$1 AND account_id=(SELECT id FROM accounts WHERE username=$2)", c, viewer)
	session := func(u string) []byte {
		hash := sha256.Sum256([]byte(uid()))
		exec("INSERT INTO sessions(token_hash,account_id,center,expires_at) SELECT $1,id,$2,now()+interval '1 hour' FROM accounts WHERE username=$3", hash[:], c, u)
		return hash[:]
	}
	h, vh := session(admin), session(viewer)
	store := e.Postgres{DB: db}
	s := e.Service{Repository: store}
	year, track, grade, course, period, kind, space, cl, cl2, off := uid(), uid(), uid(), uid(), uid(), uid(), uid(), uid(), uid(), uid()
	exec("INSERT INTO education_years(center,id,title,starts_on,ends_on,unit_minutes) VALUES($1,$2,'سال اول','2026-01-01','2026-12-31',60)", c, year)
	exec("INSERT INTO education_periods(center,id,year_id,title,starts_on,ends_on) VALUES($1,$2,$3,'دوره اول','2026-01-01','2026-06-30')", c, period, year)
	exec("INSERT INTO education_catalog(center,id,kind,code,title) VALUES($1,$2,'track','t','رشته'),($1,$3,'grade','g','پایه')", c, track, grade)
	exec("INSERT INTO education_catalog(center,id,kind,code,title,track_id) VALUES($1,$2,'course','c','درس',$3)", c, course, track)
	exec("INSERT INTO education_classes(center,id,year_id,track_id,grade_id,code,title,capacity) VALUES($1,$2,$4,$5,$6,'a','کلاس اول',1),($1,$3,$4,$5,$6,'b','کلاس مقصد',2)", c, cl, cl2, year, track, grade)
	exec("INSERT INTO education_resource_definitions(center,id,kind,code,title) VALUES($1,$2,'space-type','k','کارگاه')", c, kind)
	exec("INSERT INTO education_spaces(center,id,code,title,kind_id,capacity) VALUES($1,$2,'s','فضا',$3,20)", c, space, kind)
	exec("INSERT INTO education_offerings(center,id,year_id,period_id,class_id,course_id,title,capacity,theory_minutes,practical_minutes,session_minutes,space_kind_id,preferred_space_id) VALUES($1,$2,$3,$4,$5,$6,'ارائه',1,60,0,ARRAY[60],$7,$8)", c, off, year, period, cl, course, kind, space)
	if ys, x := s.Years(ctx, vh, c, e.Query{}); x != nil || ys.Total != 1 {
		t.Fatal("year access independent of education permission", ys, x)
	}
	for _, kind := range []string{"students", "tracks", "grades"} {
		if _, x := s.Options(ctx, vh, c, e.Query{Kind: kind}); x != nil {
			t.Fatal(kind, x)
		}
	}
	makeProfile := func(user, y string) e.Profile {
		t.Helper()
		p, x := s.Save(ctx, h, c, "", e.Command[e.Profile]{RequestID: uid(), Value: e.Profile{YearID: y, Username: user, TrackID: track, GradeID: grade, StartsOn: "2026-01-01", EndsOn: "2026-12-31"}})
		if x != nil {
			t.Fatal(x)
		}
		return p
	}
	p1, p2 := makeProfile(students[0], year), makeProfile(students[1], year)
	if _, x := s.Save(ctx, vh, c, "", e.Command[e.Profile]{RequestID: uid(), Value: p1}); !errors.Is(x, access.Denied) {
		t.Fatal("view-only mutation", x)
	}
	if _, x := s.Read(ctx, h, "school", p1.ID); !errors.Is(x, access.Denied) {
		t.Fatal("cross center", x)
	}
	profiles := []e.Profile{p1, p2}
	results := make([]e.Profile, 2)
	errs := make([]error, 2)
	requests := []string{uid(), uid()}
	var wg sync.WaitGroup
	for i := range profiles {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			results[i], errs[i] = s.Place(ctx, h, c, profiles[i].ID, e.Command[e.Placement]{RequestID: requests[i], ExpectedRevision: 1, Value: e.Placement{ClassID: cl, StartsOn: "2026-01-01", EndsOn: "2026-06-30"}})
		}(i)
	}
	wg.Wait()
	winner, loser := 0, 1
	if errs[0] != nil {
		winner, loser = 1, 0
	}
	if errs[winner] != nil || errs[loser] == nil {
		t.Fatal("last class seat", errs)
	}
	retry, x := s.Place(ctx, h, c, profiles[winner].ID, e.Command[e.Placement]{RequestID: requests[winner], ExpectedRevision: 1, Value: e.Placement{ClassID: cl, StartsOn: "2026-01-01", EndsOn: "2026-06-30"}})
	if x != nil || len(retry.Classes) != 1 {
		t.Fatal("idempotent placement", retry, x)
	}
	exec("UPDATE education_classes SET capacity=2 WHERE center=$1 AND id=$2", c, cl)
	results[loser], x = s.Place(ctx, h, c, profiles[loser].ID, e.Command[e.Placement]{RequestID: uid(), ExpectedRevision: 1, Value: e.Placement{ClassID: cl, StartsOn: "2026-01-01", EndsOn: "2026-06-30"}})
	if x != nil {
		t.Fatal(x)
	}
	for i := range results {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			profiles[i], errs[i] = s.Select(ctx, h, c, results[i].ID, e.Command[e.Selection]{RequestID: uid(), ExpectedRevision: results[i].Revision, Value: e.Selection{MembershipID: results[i].Classes[0].ID, OfferingID: off, StartsOn: "2026-01-01", EndsOn: "2026-06-30"}})
		}(i)
	}
	wg.Wait()
	winner, loser = 0, 1
	if errs[0] != nil {
		winner, loser = 1, 0
	}
	if errs[winner] != nil || errs[loser] == nil {
		t.Fatal("last offering seat", errs)
	}
	if _, x = db.Exec("UPDATE education_classes SET capacity=1 WHERE center=$1 AND id=$2", c, cl); x == nil {
		t.Fatal("capacity reduced below occupied seats")
	}
	if _, x = db.Exec("UPDATE education_periods SET ends_on='2026-02-01' WHERE center=$1 AND id=$2", c, period); x == nil {
		t.Fatal("period shrank across unit selection")
	}
	if _, x = s.Place(ctx, h, c, results[loser].ID, e.Command[e.Placement]{RequestID: uid(), ExpectedRevision: 1, Value: e.Placement{ClassID: cl2, StartsOn: "2026-01-01", EndsOn: "2026-06-30"}}); !errors.Is(x, e.Conflict) {
		t.Fatal("stale profile revision", x)
	}
	// Restore must not overbook a seat taken while the selection was deleted.
	d := deletion.Service{DB: db}
	unit := profiles[winner].Units[0]
	preview, x := d.Preview(ctx, h, c, "unit-selections", unit.ID, "delete")
	if x != nil || !preview.Allowed {
		t.Fatal(preview, x)
	}
	if x = d.Apply(ctx, h, c, "unit-selections", unit.ID, "delete", deletion.Command{RequestID: uid(), Token: preview.Token}); x != nil {
		t.Fatal(x)
	}
	current, x := s.Read(ctx, h, c, results[loser].ID)
	if x != nil {
		t.Fatal(x)
	}
	current, x = s.Select(ctx, h, c, current.ID, e.Command[e.Selection]{RequestID: uid(), ExpectedRevision: current.Revision, Value: e.Selection{MembershipID: current.Classes[0].ID, OfferingID: off, StartsOn: "2026-01-01", EndsOn: "2026-06-30"}})
	if x != nil {
		t.Fatal(x)
	}
	preview, x = d.Preview(ctx, h, c, "unit-selections", unit.ID, "restore")
	if x != nil || preview.Allowed {
		t.Fatal("restore capacity guard", preview, x)
	}
	moved, x := s.Transfer(ctx, h, c, current.ID, e.Command[e.Transfer]{RequestID: uid(), ExpectedRevision: current.Revision, Value: e.Transfer{MembershipID: current.Classes[0].ID, ClassID: cl2, EffectiveOn: "2026-03-01", Reason: "انتقال آزمایشی"}})
	if x != nil {
		t.Fatal(x)
	}
	if len(moved.Classes) != 2 || moved.Classes[0].EndsOn != "2026-02-28" || moved.Units[0].EndsOn != "2026-02-28" {
		t.Fatal("dated transfer history", moved)
	}
	events, x := s.History(ctx, vh, c, moved.ID, 1)
	if x != nil || events.Total < 4 {
		t.Fatal("history", events, x)
	}
	// One identity can have another annual record; nonoverlapping seats are not summed.
	y2 := uid()
	exec("INSERT INTO education_years(center,id,title,starts_on,ends_on,unit_minutes) VALUES($1,$2,'سال دوم','2026-01-01','2026-12-31',60)", c, y2)
	other := makeProfile(students[0], y2)
	if other.ID == p1.ID {
		t.Fatal("annual identity reused")
	}
	p3 := makeProfile(students[1], y2)
	p4 := makeProfile(students[2], y2)
	cl3 := uid()
	exec("INSERT INTO education_classes(center,id,year_id,track_id,grade_id,code,title,capacity) VALUES($1,$2,$3,$4,$5,'c','کلاس بازه‌ای',2)", c, cl3, y2, track, grade)
	for _, v := range []struct {
		p    e.Profile
		a, b string
	}{{other, "2026-01-01", "2026-03-31"}, {p3, "2026-04-01", "2026-06-30"}, {p4, "2026-01-01", "2026-06-30"}} {
		if _, x = s.Place(ctx, h, c, v.p.ID, e.Command[e.Placement]{RequestID: uid(), ExpectedRevision: v.p.Revision, Value: e.Placement{ClassID: cl3, StartsOn: v.a, EndsOn: v.b}}); x != nil {
			t.Fatal("interval occupancy", x)
		}
	}
}
