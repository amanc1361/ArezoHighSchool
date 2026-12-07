package exams

import (
	"arezo/internal/access"
	"arezo/migrations"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"errors"
	"os"
	"strings"
	"testing"
)

func TestEducationAudience(t *testing.T) {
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
		var v string
		if e := db.QueryRow("SELECT gen_random_uuid()::text").Scan(&v); e != nil {
			t.Fatal(e)
		}
		return v
	}
	c := "audience-" + uid()
	exec("INSERT INTO centers(slug,title,description,position) VALUES($1,'مخاطبان آزمون','',99)", c)
	exec("INSERT INTO center_policies(center) VALUES($1)", c)
	users := []string{c + "-author", c + "-s1", c + "-s2", c + "-s3"}
	for i, u := range users {
		role := "student"
		if i == 0 {
			role = "teacher"
		}
		exec("INSERT INTO accounts(username,display_name,password_hash) VALUES($1,$1,'unused')", u)
		exec("INSERT INTO memberships(account_id,center,role) SELECT id,$2,$3 FROM accounts WHERE username=$1", u, c, role)
	}
	exec("UPDATE memberships SET grants=ARRAY['exams.design','exams.publish'] WHERE center=$1 AND account_id=(SELECT id FROM accounts WHERE username=$2)", c, users[0])
	session := func(user string) []byte {
		h := sha256.Sum256([]byte(uid()))
		exec("INSERT INTO sessions(token_hash,account_id,center,expires_at) SELECT $1,id,$2,now()+interval '1 hour' FROM accounts WHERE username=$3", h[:], c, user)
		return h[:]
	}
	h, student := session(users[0]), session(users[1])
	s := Service{Repository: Postgres{db}}
	year, track, grade, course, cl, period, kind, room, off := uid(), uid(), uid(), uid(), uid(), uid(), uid(), uid(), uid()
	exec("INSERT INTO education_years(center,id,title,starts_on,ends_on,unit_minutes) VALUES($1,$2,'سال آزمون','2020-01-01','2099-12-31',60)", c, year)
	exec("INSERT INTO education_catalog(center,id,kind,code,title) VALUES($1,$2,'track','t','رشته'),($1,$3,'grade','g','پایه')", c, track, grade)
	exec("INSERT INTO education_catalog(center,id,kind,code,title,track_id) VALUES($1,$2,'course','d','درس',$3)", c, course, track)
	exec("INSERT INTO education_periods(center,id,year_id,title,starts_on,ends_on) VALUES($1,$2,$3,'دوره','2020-01-01','2099-12-31')", c, period, year)
	exec("INSERT INTO education_classes(center,id,year_id,track_id,grade_id,code,title,capacity) VALUES($1,$2,$3,$4,$5,'a','کلاس',30)", c, cl, year, track, grade)
	exec("INSERT INTO education_resource_definitions(center,id,kind,code,title) VALUES($1,$2,'space-type','r','نوع فضا')", c, kind)
	exec("INSERT INTO education_spaces(center,id,code,title,kind_id,capacity) VALUES($1,$2,'r','فضا',$3,30)", c, room, kind)
	exec("INSERT INTO education_offerings(center,id,year_id,period_id,class_id,course_id,title,capacity,theory_minutes,practical_minutes,session_minutes,space_kind_id,preferred_space_id) VALUES($1,$2,$3,$4,$5,$6,'ارائه درس',30,60,0,ARRAY[60],$7,$8)", c, off, year, period, cl, course, kind, room)
	for i, u := range users[1:] {
		profile, membership := uid(), uid()
		start, end := "2020-01-01", "2099-12-31"
		if i == 1 {
			start = "2080-01-02"
		}
		if i == 2 {
			end = "2079-12-31"
		}
		exec("INSERT INTO student_enrollments(center,id,year_id,account_id,track_id,grade_id,starts_on,ends_on,note) SELECT $1,$2,$3,id,$4,$5,'2020-01-01','2099-12-31','PRIVATE_NOTE' FROM accounts WHERE username=$6", c, profile, year, track, grade, u)
		exec("INSERT INTO student_class_memberships(center,id,year_id,enrollment_id,class_id,starts_on,ends_on) VALUES($1,$2,$3,$4,$5,$6,$7)", c, membership, year, profile, cl, start, end)
		exec("INSERT INTO student_unit_selections(center,year_id,enrollment_id,membership_id,offering_id,starts_on,ends_on) VALUES($1,$2,$3,$4,$5,$6,$7)", c, year, profile, membership, off, start, end)
	}
	group := uid()
	exec("INSERT INTO candidate_groups(center,id,title) VALUES($1,$2,'گروه')", c, group)
	exec("INSERT INTO candidate_group_members SELECT $1,$2,id FROM accounts WHERE username=$3", c, group, users[1])
	content := Content{YearID: year, Classes: []string{cl}, Offerings: []string{off}, Users: []string{users[1]}, Groups: []string{group}, OpensLocal: "2080-01-01T08:00", ClosesLocal: "2080-01-01T10:00"}
	preview := func(p Content) AudiencePage[AudiencePerson] {
		t.Helper()
		v, e := s.AudiencePreview(ctx, h, c, p, AudienceQuery{})
		if e != nil {
			t.Fatal(e)
		}
		return v
	}
	v := preview(content)
	if v.Total != 1 || len(v.Items) != 1 || len(v.Items[0].Sources) != 4 {
		t.Fatal("union, duplicate or date boundary", v)
	}
	content.Users = []string{users[3]}
	content.Groups = []string{}
	v = preview(content)
	if v.Total != 2 {
		t.Fatal("explicit exception", v)
	}
	raw, _ := json.Marshal(v)
	if string(raw) == "" || containsPrivate(raw) {
		t.Fatal("private field leaked")
	}
	source, e := s.AudienceSources(ctx, h, c, AudienceQuery{Kind: "offerings", Year: year})
	if e != nil || source.Total != 1 {
		t.Fatal("source catalog", source, e)
	}
	if _, e = s.AudiencePreview(ctx, student, c, content, AudienceQuery{}); !errors.Is(e, access.Denied) {
		t.Fatal("student can enumerate", e)
	}
	wrong := content
	wrong.YearID = uid()
	if _, e = s.AudiencePreview(ctx, h, c, wrong, AudienceQuery{}); !errors.Is(e, Invalid) {
		t.Fatal("wrong year", e)
	}
	if _, e = s.AudienceSources(ctx, h, "school", AudienceQuery{Kind: "classes", Year: year}); !errors.Is(e, access.Denied) {
		t.Fatal("cross center", e)
	}
	// The catalog and preview share the very same resolver, including live revocation.
	content.Users = []string{}
	content.Title = "آزمون آموزشی"
	content.Minutes = 30
	content.Questions = []Selection{}
	exam := uid()
	raw, _ = json.Marshal(content)
	exec("INSERT INTO exams(center,id,author_id,content,published_at,opens_at,closes_at,timezone) SELECT $1,$2,id,$3,now(),'2080-01-01 04:30Z','2080-01-01 06:30Z','Asia/Tehran' FROM accounts WHERE username=$4", c, exam, string(raw), users[0])
	list, e := s.List(ctx, student, c, "", 1)
	if e != nil || list.Total != 1 {
		t.Fatal("catalog eligibility", list, e)
	}
	exec("UPDATE student_unit_selections SET deleted_at=now() WHERE center=$1", c)
	exec("UPDATE student_class_memberships SET deleted_at=now() WHERE center=$1", c)
	if v = preview(content); v.Total != 0 {
		t.Fatal("deleted memberships still eligible", v)
	}
	list, e = s.List(ctx, student, c, "", 1)
	if e != nil || list.Total != 0 {
		t.Fatal("same session still sees exam", list, e)
	}
	stored, e := s.ReadAudience(ctx, h, c, exam, AudienceQuery{})
	if e != nil || stored.Total != 0 {
		t.Fatal("saved audience diverges from catalog", stored, e)
	}
	if _, e = s.ReadAudience(ctx, student, c, exam, AudienceQuery{}); !errors.Is(e, access.Denied) {
		t.Fatal("student reads roster", e)
	}
	content.Users = []string{users[1]}
	if v = preview(content); v.Total != 1 {
		t.Fatal("explicit user incorrectly revoked", v)
	}
	exec("UPDATE memberships SET active=false WHERE center=$1 AND account_id=(SELECT id FROM accounts WHERE username=$2)", c, users[1])
	if _, e = s.AudiencePreview(ctx, h, c, content, AudienceQuery{}); !errors.Is(e, Invalid) {
		t.Fatal("inactive explicit user", e)
	}
	extras := []string{}
	for i := 0; i < 22; i++ {
		user := "extra-" + uid()
		extras = append(extras, user)
		exec("INSERT INTO accounts(username,display_name,password_hash) VALUES($1,'هنرجوی اضافی','unused')", user)
		exec("INSERT INTO memberships(account_id,center,role) SELECT id,$2,'student' FROM accounts WHERE username=$1", user, c)
	}
	options, e := s.AudienceSources(ctx, h, c, AudienceQuery{Kind: "users", Search: "اضافی", Page: 2})
	if e != nil || options.Total != 22 || len(options.Items) != 2 {
		t.Fatal("source pagination", options, e)
	}
	content.Classes = nil
	content.Offerings = nil
	content.Users = extras
	people, e := s.AudiencePreview(ctx, h, c, content, AudienceQuery{Page: 2})
	if e != nil || people.Total != 22 || len(people.Items) != 2 {
		t.Fatal("roster pagination", people, e)
	}
}
func containsPrivate(raw []byte) bool {
	for _, word := range []string{"PRIVATE_NOTE", "password", "note"} {
		if strings.Contains(string(raw), word) {
			return true
		}
	}
	return false
}
