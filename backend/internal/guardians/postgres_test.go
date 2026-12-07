package guardians_test

import (
	"arezo/internal/access"
	"arezo/internal/deletion"
	"arezo/internal/enrollment"
	g "arezo/internal/guardians"
	"arezo/migrations"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"errors"
	_ "github.com/lib/pq"
	"os"
	"strings"
	"sync"
	"testing"
)

func TestFamilyAuthorityRevocationAndPrivacy(t *testing.T) {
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
		if _, e := db.Exec(q, args...); e != nil {
			t.Fatal(e)
		}
	}
	uid := func() string {
		t.Helper()
		var v string
		if e := db.QueryRow("SELECT gen_random_uuid()::text").Scan(&v); e != nil {
			t.Fatal(e)
		}
		return v
	}
	c := "family-" + uid()
	admin, viewer, g1, g2, g3 := c+"-admin", c+"-viewer", c+"-g1", c+"-g2", c+"-teacher"
	students := []string{c + "-s1", c + "-s2", c + "-s3"}
	exec("INSERT INTO centers(slug,title,description,position) VALUES($1,'مرکز خانواده','',99)", c)
	for _, u := range append([]string{admin, viewer, g1, g2, g3}, students...) {
		role := "guardian"
		if u == admin || u == viewer || u == g3 {
			role = "teacher"
		}
		if strings.Contains(u, "-s") {
			role = "student"
		}
		exec("INSERT INTO accounts(username,display_name,password_hash) VALUES($1,$1,'unused')", u)
		exec("INSERT INTO memberships(account_id,center,role) SELECT id,$2,$3 FROM accounts WHERE username=$1", u, c, role)
	}
	exec("UPDATE memberships SET grants=ARRAY['guardians.manage','guardians.delete'] WHERE center=$1 AND account_id=(SELECT id FROM accounts WHERE username=$2)", c, admin)
	exec("UPDATE memberships SET grants=ARRAY['guardians.view'] WHERE center=$1 AND account_id=(SELECT id FROM accounts WHERE username=$2)", c, viewer)
	session := func(user string) []byte {
		hash := sha256.Sum256([]byte(uid()))
		exec("INSERT INTO sessions(token_hash,account_id,center,expires_at) SELECT $1,id,$2,now()+interval '1 hour' FROM accounts WHERE username=$3", hash[:], c, user)
		return hash[:]
	}
	h, vh, h1, h2, h3 := session(admin), session(viewer), session(g1), session(g2), session(g3)
	service := g.Service{Repository: g.Postgres{DB: db}}
	var today, end, future, expired string
	if err = db.QueryRow("SELECT local_day::text,(local_day+365)::text,(local_day+1)::text,(local_day-1)::text FROM (SELECT (now() AT TIME ZONE timezone)::date AS local_day FROM centers WHERE slug=$1) x", c).Scan(&today, &end, &future, &expired); err != nil {
		t.Fatal(err)
	}
	year, track, grade, course, cl, period, kind, room, off := uid(), uid(), uid(), uid(), uid(), uid(), uid(), uid(), uid()
	exec("INSERT INTO education_years(center,id,title,starts_on,ends_on,unit_minutes) VALUES($1,$2,'سال خانواده','2020-01-01','2099-12-31',60)", c, year)
	exec("INSERT INTO education_catalog(center,id,kind,code,title) VALUES($1,$2,'track','t','رشته هنر'),($1,$3,'grade','g','پایه اول')", c, track, grade)
	exec("INSERT INTO education_catalog(center,id,kind,code,title,track_id) VALUES($1,$2,'course','d','درس هنر',$3)", c, course, track)
	exec("INSERT INTO education_periods(center,id,year_id,title,starts_on,ends_on) VALUES($1,$2,$3,'دوره خانواده','2020-01-01','2099-12-31')", c, period, year)
	exec("INSERT INTO education_classes(center,id,year_id,track_id,grade_id,code,title,capacity) VALUES($1,$2,$3,$4,$5,'a','کلاس خانواده',20)", c, cl, year, track, grade)
	exec("INSERT INTO education_resource_definitions(center,id,kind,code,title) VALUES($1,$2,'space-type','r','فضا')", c, kind)
	exec("INSERT INTO education_spaces(center,id,code,title,kind_id,capacity) VALUES($1,$2,'r','فضای خانواده',$3,20)", c, room, kind)
	exec("INSERT INTO education_offerings(center,id,year_id,period_id,class_id,course_id,title,capacity,theory_minutes,practical_minutes,session_minutes,space_kind_id,preferred_space_id) VALUES($1,$2,$3,$4,$5,$6,'ارائه خانواده',20,60,0,ARRAY[60],$7,$8)", c, off, year, period, cl, course, kind, room)
	profiles := map[string]string{}
	for _, u := range students {
		id, membership := uid(), uid()
		profiles[u] = id
		exec("INSERT INTO student_enrollments(center,id,year_id,account_id,track_id,grade_id,starts_on,ends_on,note) SELECT $1,$2,$3,id,$4,$5,'2020-01-01','2099-12-31','PRIVATE_ADMIN_NOTE_NEVER_FOR_FAMILY' FROM accounts WHERE username=$6", c, id, year, track, grade, u)
		exec("INSERT INTO student_class_memberships(center,id,year_id,enrollment_id,class_id,starts_on,ends_on) VALUES($1,$2,$3,$4,$5,'2020-01-01','2099-12-31')", c, membership, year, id, cl)
		exec("INSERT INTO student_unit_selections(center,year_id,enrollment_id,membership_id,offering_id,starts_on,ends_on) VALUES($1,$2,$3,$4,$5,'2020-01-01','2099-12-31')", c, year, id, membership, off)
	}
	input := func(guardian, student string) g.Input {
		return g.Input{Guardian: guardian, Student: student, Kind: "mother", StartsOn: today, EndsOn: end, Active: true, Scopes: g.Scopes{Enrollment: true}, Reason: "ثبت ارتباط با بررسی مسئول آموزش"}
	}
	save := func(id string, revision int, v g.Input) g.Link {
		t.Helper()
		out, e := service.Save(ctx, h, c, id, g.Command{RequestID: uid(), ExpectedRevision: revision, Value: v})
		if e != nil {
			t.Fatal(e)
		}
		return out
	}
	v := input(g1, students[0])
	request := uid()
	first, err := service.Save(ctx, h, c, "", g.Command{RequestID: request, Value: v})
	if err != nil {
		t.Fatal(err)
	}
	retry, err := service.Save(ctx, h, c, "", g.Command{RequestID: request, Value: v})
	if err != nil || retry.ID != first.ID {
		t.Fatal("idempotency", retry, err)
	}
	second := save("", 0, input(g1, students[1]))
	otherInput := input(g2, students[0])
	otherInput.Scopes = g.Scopes{Units: true}
	other := save("", 0, otherInput)
	_ = other
	if _, e := service.Save(ctx, vh, c, "", g.Command{RequestID: uid(), Value: input(g2, students[1])}); !errors.Is(e, access.Denied) {
		t.Fatal("read-only mutation", e)
	}
	if _, e := service.Read(ctx, h1, c, first.ID); !errors.Is(e, access.Denied) {
		t.Fatal("guardian admin access", e)
	}
	if _, e := (enrollment.Service{Repository: enrollment.Postgres{DB: db}}).Read(ctx, h1, c, profiles[students[0]]); !errors.Is(e, access.Denied) {
		t.Fatal("guardian enrollment bypass", e)
	}
	child, err := service.ChildRecord(ctx, h1, c, students[0], profiles[students[0]])
	if err != nil || child.Education == nil || len(child.Classes) != 0 || len(child.Units) != 0 {
		t.Fatal("field scope", child, err)
	}
	raw, _ := json.Marshal(child)
	if strings.Contains(string(raw), "PRIVATE_ADMIN") || strings.Contains(string(raw), "note") || strings.Contains(string(raw), "reason") {
		t.Fatal("private staff data leaked")
	}
	if child.Annual.StartsOn != today || child.Annual.EndsOn != end {
		t.Fatal("visible dates not clipped", child)
	}
	if _, e := service.ChildRecord(ctx, h1, c, students[2], profiles[students[2]]); !errors.Is(e, access.Denied) {
		t.Fatal("unrelated child", e)
	}
	if _, e := service.ChildRecord(ctx, h1, c, students[0], profiles[students[1]]); !errors.Is(e, g.Missing) {
		t.Fatal("guessed enrollment id", e)
	}
	if _, e := service.Children(ctx, h1, "school", g.Query{}); !errors.Is(e, access.Denied) {
		t.Fatal("center isolation", e)
	}
	v.Scopes = g.Scopes{Classes: true}
	first = save(first.ID, first.Revision, v)
	child, err = service.ChildRecord(ctx, h1, c, students[0], profiles[students[0]])
	if err != nil || child.Education != nil || len(child.Classes) != 1 || len(child.Units) != 0 || child.Classes[0].StartsOn != today {
		t.Fatal("scope change in existing session", child, err)
	}
	if _, e := service.Save(ctx, h, c, first.ID, g.Command{RequestID: uid(), ExpectedRevision: 1, Value: v}); !errors.Is(e, g.Conflict) {
		t.Fatal("stale revision", e)
	}
	v.Active = false
	v.Reason = "لغو دسترسی این ولی"
	first = save(first.ID, first.Revision, v)
	if _, e := service.ChildRecord(ctx, h1, c, students[0], profiles[students[0]]); !errors.Is(e, access.Denied) {
		t.Fatal("revocation did not affect existing session", e)
	}
	if _, e := service.ChildRecord(ctx, h1, c, students[1], profiles[students[1]]); e != nil {
		t.Fatal("another child revoked", e)
	}
	child, err = service.ChildRecord(ctx, h2, c, students[0], profiles[students[0]])
	if err != nil || child.Education != nil || len(child.Classes) != 0 || len(child.Units) != 1 {
		t.Fatal("another guardian revoked or scope leaked", child, err)
	}
	futureInput := input(g2, students[1])
	futureInput.StartsOn = future
	save("", 0, futureInput)
	expiredInput := input(g2, students[2])
	expiredInput.StartsOn = "2020-01-01"
	expiredInput.EndsOn = expired
	save("", 0, expiredInput)
	for _, student := range students[1:] {
		if _, e := service.ChildRecord(ctx, h2, c, student, profiles[student]); !errors.Is(e, access.Denied) {
			t.Fatal("date window bypass", student, e)
		}
	}
	// Family authority also works for a teacher who is a guardian; role replacement is unnecessary.
	save("", 0, input(g3, students[0]))
	if _, e := service.ChildRecord(ctx, h3, c, students[0], profiles[students[0]]); e != nil {
		t.Fatal("dual identity", e)
	}
	// Two distinct concurrent commands cannot create overlapping authority for the same pair.
	var wg sync.WaitGroup
	errs := make([]error, 2)
	for i := range errs {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			_, errs[i] = service.Save(ctx, h, c, "", g.Command{RequestID: uid(), Value: input(g1, students[2])})
		}(i)
	}
	wg.Wait()
	if (errs[0] == nil) == (errs[1] == nil) {
		t.Fatal("overlapping grants", errs)
	}
	d := deletion.Service{DB: db}
	preview, e := d.Preview(ctx, h, c, "guardian-links", second.ID, "delete")
	if e != nil || !preview.Allowed {
		t.Fatal(preview, e)
	}
	if e = d.Apply(ctx, h, c, "guardian-links", second.ID, "delete", deletion.Command{RequestID: uid(), Token: preview.Token}); e != nil {
		t.Fatal(e)
	}
	if _, e = service.ChildRecord(ctx, h1, c, students[1], profiles[students[1]]); !errors.Is(e, access.Denied) {
		t.Fatal("deleted relationship still grants access", e)
	}
	preview, e = d.Preview(ctx, h, c, "guardian-links", second.ID, "restore")
	if e != nil || !preview.Allowed {
		t.Fatal(preview, e)
	}
	if e = d.Apply(ctx, h, c, "guardian-links", second.ID, "restore", deletion.Command{RequestID: uid(), Token: preview.Token}); e != nil {
		t.Fatal(e)
	}
	restored, e := service.Read(ctx, h, c, second.ID)
	if e != nil || restored.Active {
		t.Fatal("restore silently reauthorized guardian", restored, e)
	}
	if _, e = service.ChildRecord(ctx, h1, c, students[1], profiles[students[1]]); !errors.Is(e, access.Denied) {
		t.Fatal("restored inactive relationship grants access", e)
	}
	history, e := service.History(ctx, vh, c, first.ID, 1)
	if e != nil || history.Total != 3 || history.Items[0].Before == nil || history.Items[0].After.Active {
		t.Fatal("audited changes", history, e)
	}
	exec("UPDATE memberships SET active=false WHERE center=$1 AND account_id=(SELECT id FROM accounts WHERE username=$2)", c, g2)
	if _, e = service.Children(ctx, h2, c, g.Query{}); !errors.Is(e, access.Denied) {
		t.Fatal("inactive guardian session", e)
	}
	for _, kind := range []string{"students", "guardians"} {
		if _, e = service.Options(ctx, vh, c, g.Query{Kind: kind}); e != nil {
			t.Fatal("lookup", e)
		}
	}
	if _, e = service.Settings(ctx, vh, c); e != nil {
		t.Fatal(e)
	}
}
