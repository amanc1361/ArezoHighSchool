package deletion_test

import (
	"arezo/internal/access"
	"arezo/internal/deletion"
	"arezo/internal/education"
	"arezo/internal/exams"
	"arezo/internal/questions"
	"arezo/migrations"
	"context"
	"crypto/sha256"
	"database/sql"
	"errors"
	_ "github.com/lib/pq"
	"os"
	"testing"
)

func TestReversibleDeletionBoundaries(t *testing.T) {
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
		var s string
		if e := db.QueryRow("SELECT gen_random_uuid()::text").Scan(&s); e != nil {
			t.Fatal(e)
		}
		return s
	}
	c := "delete-" + uid()
	admin := "manager-" + c
	teacher := "teacher-" + c
	reader := "reader-" + c
	exec("INSERT INTO centers(slug,title,description,position,candidate_groups_enabled) VALUES($1,'مرکز حذف','',99,true)", c)
	exec("INSERT INTO center_policies(center) VALUES($1)", c)
	for _, u := range []string{admin, teacher, reader} {
		exec("INSERT INTO accounts(username,display_name,password_hash) VALUES($1,$1,'unused')", u)
		role := "teacher"
		if u == admin {
			role = "admin"
		}
		exec("INSERT INTO memberships(account_id,center,role) SELECT id,$2,$3 FROM accounts WHERE username=$1", u, c, role)
	}
	session := func(u string) []byte {
		h := sha256.Sum256([]byte(uid()))
		exec("INSERT INTO sessions(token_hash,account_id,center,expires_at) SELECT $1,id,$2,now()+interval '1 hour' FROM accounts WHERE username=$3", h[:], c, u)
		return h[:]
	}
	h := session(admin)
	rh := session(reader)
	s := deletion.Service{DB: db}
	apply := func(resource, key, action string) deletion.Command {
		t.Helper()
		p, e := s.Preview(ctx, h, c, resource, key, action)
		if e != nil {
			t.Fatalf("preview %s: %v", resource, e)
		}
		if !p.Allowed {
			t.Fatalf("blocked %s: %v", resource, p.Blockers)
		}
		cmd := deletion.Command{RequestID: uid(), Token: p.Token}
		if e = s.Apply(ctx, h, c, resource, key, action, cmd); e != nil {
			t.Fatalf("apply %s: %v", resource, e)
		}
		return cmd
	}
	blocked := func(resource, key string) {
		t.Helper()
		p, e := s.Preview(ctx, h, c, resource, key, "delete")
		if e != nil || p.Allowed || len(p.Blockers) == 0 {
			t.Fatalf("expected blocked %s: %+v %v", resource, p, e)
		}
	}
	year, period, track, grade, course, kind, equipment, space, class, instructor, offering := uid(), uid(), uid(), uid(), uid(), uid(), uid(), uid(), uid(), uid(), uid()
	exec("INSERT INTO education_years(center,id,title,starts_on,ends_on,unit_minutes) VALUES($1,$2,'سال حذف','2026-01-01','2026-12-31',60)", c, year)
	exec("INSERT INTO education_periods(center,id,year_id,title,starts_on,ends_on) VALUES($1,$2,$3,'دوره حذف','2026-01-01','2026-12-31')", c, period, year)
	exec("INSERT INTO education_catalog(center,id,kind,code,title) VALUES($1,$2,'track','t','رشته'),($1,$3,'grade','g','پایه')", c, track, grade)
	exec("INSERT INTO education_catalog(center,id,kind,code,title,track_id) VALUES($1,$2,'course','c','درس',$3)", c, course, track)
	exec("INSERT INTO education_resource_definitions(center,id,kind,code,title) VALUES($1,$2,'space-type','k','کارگاه'),($1,$3,'equipment','e','رایانه')", c, kind, equipment)
	exec("INSERT INTO education_spaces(center,id,code,title,kind_id,capacity) VALUES($1,$2,'s','فضای حذف',$3,20)", c, space, kind)
	exec("INSERT INTO education_space_equipment(center,space_id,equipment_id,quantity) VALUES($1,$2,$3,10)", c, space, equipment)
	exec("INSERT INTO education_classes(center,id,year_id,track_id,grade_id,code,title,capacity) VALUES($1,$2,$3,$4,$5,'cl','کلاس حذف',20)", c, class, year, track, grade)
	exec("INSERT INTO education_instructors(center,id,year_id,account_id,daily_minutes,weekly_minutes,availability,exceptions) SELECT $1,$2,$3,id,120,600,'[{\"day\":0,\"start\":480,\"end\":600}]','[]' FROM accounts WHERE username=$4", c, instructor, year, teacher)
	exec("INSERT INTO education_instructor_courses(center,instructor_id,course_id) VALUES($1,$2,$3)", c, instructor, course)
	exec("INSERT INTO education_offerings(center,id,year_id,period_id,class_id,course_id,title,capacity,theory_minutes,practical_minutes,session_minutes,space_kind_id,preferred_space_id) VALUES($1,$2,$3,$4,$5,$6,'ارائه حذف',10,60,0,ARRAY[60],$7,$8)", c, offering, year, period, class, course, kind, space)
	exec("INSERT INTO education_offering_instructors(center,offering_id,year_id,instructor_id) VALUES($1,$2,$3,$4)", c, offering, year, instructor)
	for _, v := range []struct{ r, k string }{{"years", year}, {"periods", period}, {"catalog", track}, {"catalog", course}, {"classes", class}, {"spaces", space}, {"instructors", instructor}, {"members", teacher}, {"resource-definitions", equipment}, {"resource-definitions", kind}} {
		blocked(v.r, v.k)
	}
	if _, e = s.Preview(ctx, rh, c, "spaces", space, "delete"); !errors.Is(e, access.Denied) {
		t.Fatalf("reader delete permission: %v", e)
	}
	if _, e = s.Preview(ctx, h, "school", "spaces", space, "delete"); !errors.Is(e, access.Denied) {
		t.Fatalf("center isolation: %v", e)
	}
	p, e := s.Preview(ctx, h, c, "offerings", offering, "delete")
	if e != nil {
		t.Fatal(e)
	}
	exec("UPDATE education_offerings SET revision=revision+1 WHERE center=$1 AND id=$2", c, offering)
	if e = s.Apply(ctx, h, c, "offerings", offering, "delete", deletion.Command{uid(), p.Token}); !errors.Is(e, deletion.Conflict) {
		t.Fatalf("stale preview: %v", e)
	}
	cmd := apply("offerings", offering, "delete")
	pg, e := (education.PlanningService{Repository: education.Postgres{DB: db}}).Offerings(ctx, h, c, education.Query{YearID: year, Page: 1})
	if e != nil || pg.Total != 0 {
		t.Fatalf("deleted offering still listed: %v %+v", e, pg)
	}
	apply("offerings", offering, "restore")
	if e = s.Apply(ctx, h, c, "offerings", offering, "delete", cmd); e != nil {
		t.Fatalf("retry: %v", e)
	}
	var deleted, active bool
	if e = db.QueryRow("SELECT deleted_at IS NOT NULL,active FROM education_offerings WHERE center=$1 AND id=$2", c, offering).Scan(&deleted, &active); e != nil || deleted || active {
		t.Fatalf("old retry deleted restored row: %v %v %v", e, deleted, active)
	}
	apply("offerings", offering, "delete")
	for _, v := range []struct{ r, k string }{{"classes", class}, {"spaces", space}, {"instructors", instructor}, {"periods", period}, {"catalog", course}, {"catalog", track}, {"catalog", grade}, {"resource-definitions", equipment}, {"resource-definitions", kind}, {"years", year}} {
		apply(v.r, v.k, "delete")
	}
	// Deleted-parent references must also fail for direct/racing writes.
	_, e = db.Exec("INSERT INTO education_periods(center,year_id,title,starts_on,ends_on) VALUES($1,$2,'نباید ساخته شود','2026-01-01','2026-02-01')", c, year)
	if e == nil {
		t.Fatal("new reference to deleted year accepted")
	}
	apply("years", year, "restore")
	apply("catalog", track, "restore")
	apply("catalog", grade, "restore")
	apply("catalog", course, "restore")
	apply("periods", period, "restore")
	apply("instructors", instructor, "restore")
	apply("resource-definitions", kind, "restore")
	p, e = s.Preview(ctx, h, c, "spaces", space, "restore")
	if e != nil || p.Allowed {
		t.Fatal("missing equipment must block restoration", e)
	}
	apply("resource-definitions", equipment, "restore")
	apply("spaces", space, "restore")
	apply("classes", class, "restore")
	apply("offerings", offering, "restore")
	// Question/exam snapshots survive bank deletion; drafts must release references first.
	qid, exam := uid(), uid()
	exec("INSERT INTO questions(center,id,author_id) SELECT $1,$2,id FROM accounts WHERE username=$3", c, qid, admin)
	exec(`INSERT INTO question_versions(center,question_id,version,content,answer_key,actor_id,request_id,fingerprint,course_id) SELECT $1,$2,1,jsonb_build_object('prompt','سؤال حذف','subject','درس','choices',jsonb_build_array('الف','ب'),'points100',100,'courseId',$3::text),0,id,$4,'x'::bytea,$3::uuid FROM accounts WHERE username=$5`, c, qid, course, uid(), admin)
	exec(`INSERT INTO exams(center,id,author_id,content) SELECT $1,$2,id,jsonb_build_object('title','آزمون حذف','questions',jsonb_build_array(jsonb_build_object('id',$3::text,'version',1)),'users','[]'::jsonb,'groups','[]'::jsonb,'opensLocal','2026-01-01T10:00','closesLocal','2026-12-31T12:00','minutes',30) FROM accounts WHERE username=$4`, c, exam, qid, admin)
	blocked("questions", qid)
	exec("INSERT INTO exam_questions(center,exam_id,position,question_id,question_version,content,answer_key) SELECT center,$2,0,question_id,version,content,answer_key FROM question_versions WHERE center=$1 AND question_id=$3", c, exam, qid)
	exec("UPDATE exams SET published_at=now(),opens_at='2026-01-01',closes_at='2026-12-31',timezone='Asia/Tehran' WHERE center=$1 AND id=$2", c, exam)
	apply("questions", qid, "delete")
	if _, e = (questions.Postgres{DB: db}).Read(ctx, h, c, qid, 0); !errors.Is(e, questions.Missing) {
		t.Fatalf("deleted bank question readable: %v", e)
	}
	ep, e := (exams.Postgres{DB: db}).Read(ctx, h, c, exam)
	if e != nil || len(ep.Questions) != 1 {
		t.Fatalf("published snapshot lost: %v %+v", e, ep)
	}
	apply("exams", exam, "delete")
	if _, e = (exams.Postgres{DB: db}).Read(ctx, h, c, exam); !errors.Is(e, exams.Missing) {
		t.Fatalf("deleted exam readable: %v", e)
	}
	apply("exams", exam, "restore")
	apply("questions", qid, "restore")
	// Membership deletion revokes only this center's sessions and restores inactive.
	apply("offerings", offering, "delete")
	apply("instructors", instructor, "delete")
	th := session(teacher)
	apply("members", teacher, "delete")
	var count int
	db.QueryRow("SELECT count(*) FROM sessions WHERE token_hash=$1", th).Scan(&count)
	if count != 0 {
		t.Fatal("deleted member session retained")
	}
	apply("members", teacher, "restore")
	blocked("members", admin)
	exec("UPDATE memberships SET grants=ARRAY['members.delete'] WHERE center=$1 AND account_id=(SELECT id FROM accounts WHERE username=$2)", c, reader)
	last, e := s.Preview(ctx, rh, c, "members", admin, "delete")
	if e != nil || last.Allowed {
		t.Fatal("last-admin protection", last, e)
	}
	blocked("roles", "admin")
	role := uid()
	exec("INSERT INTO roles(code,title,center) VALUES($1,'نقش قابل حذف',$2)", role, c)
	apply("roles", role, "delete")
	apply("roles", role, "restore")
	group := uid()
	exec("INSERT INTO candidate_groups(center,id,title) VALUES($1,$2,'گروه حذف')", c, group)
	exec("INSERT INTO candidate_group_features VALUES($1,$2,'exam.participate')", c, group)
	exec("INSERT INTO center_features VALUES($1,'exam.participate')", c)
	exec("UPDATE memberships SET role='student' WHERE center=$1 AND account_id=(SELECT id FROM accounts WHERE username=$2)", c, reader)
	exec("INSERT INTO candidate_group_members(center,group_id,account_id) SELECT $1,$2,id FROM accounts WHERE username=$3", c, group, reader)
	checkFeature := func(want string) {
		t.Helper()
		var reason string
		if e = db.QueryRow("SELECT reason FROM member_feature_decisions WHERE center=$1 AND account_id=(SELECT id FROM accounts WHERE username=$2) AND code='exam.participate'", c, reader).Scan(&reason); e != nil || reason != want {
			t.Fatalf("group feature: want %s, got %s: %v", want, reason, e)
		}
	}
	checkFeature("group")
	apply("groups", group, "delete")
	checkFeature("unassigned")
	apply("groups", group, "restore")
	checkFeature("group")
	var phone string
	if e = db.QueryRow("SELECT '09'||lpad(floor(random()*1000000000)::text,9,'0')").Scan(&phone); e != nil {
		t.Fatal(e)
	}
	exec("INSERT INTO mobile_invitations(mobile,center,username,display_name,password_hash,issued_by) VALUES($1,$2,$3,'دعوت حذف','unused',$4)", phone, c, "invite-"+c, admin)
	apply("invitations", phone, "delete")
	apply("invitations", phone, "restore")
	image := uid()
	exec("INSERT INTO question_images(center,id,owner_id,mime,data) SELECT $1,$2,id,'image/png','x' FROM accounts WHERE username=$3", c, image, admin)
	apply("question-images", image, "delete")
	apply("question-images", image, "restore")
	// Every registered resource has a valid, paginated metadata query.
	for _, sp := range deletion.Registry() {
		if sp.Code == "site-media" {
			continue
		}
		pg, e := s.List(ctx, h, c, sp.Code, "", false, 1)
		if e != nil {
			t.Fatalf("list %s: %v", sp.Code, e)
		}
		if pg.PageSize != 20 {
			t.Fatal("pagination missing")
		}
	}

	// Public files are school-scoped; historical content protects an in-use upload.
	exec("INSERT INTO memberships(account_id,center,role,grants) SELECT id,'school','teacher',ARRAY['site.delete'] FROM accounts WHERE username=$1", admin)
	sh := sha256.Sum256([]byte(uid()))
	exec("INSERT INTO sessions(token_hash,account_id,center,expires_at) SELECT $1,id,'school',now()+interval '1 hour' FROM accounts WHERE username=$2", sh[:], admin)
	media := uid()
	exec("INSERT INTO site_media(id,mime,data,actor) VALUES($1,'image/png','x',$2)", media, admin)
	mediaPreview, e := s.Preview(ctx, sh[:], "school", "site-media", media, "delete")
	if e != nil || !mediaPreview.Allowed {
		t.Fatal("unused public media", mediaPreview, e)
	}
	if e = s.Apply(ctx, sh[:], "school", "site-media", media, "delete", deletion.Command{uid(), mediaPreview.Token}); e != nil {
		t.Fatal(e)
	}
	mediaPreview, e = s.Preview(ctx, sh[:], "school", "site-media", media, "restore")
	if e != nil {
		t.Fatal(e)
	}
	if e = s.Apply(ctx, sh[:], "school", "site-media", media, "restore", deletion.Command{uid(), mediaPreview.Token}); e != nil {
		t.Fatal(e)
	}
	exec("INSERT INTO site_content_history(revision,actor,action,payload) VALUES((SELECT coalesce(max(revision),0)+1 FROM site_content_history),$1,'draft',jsonb_build_object('image','/api/site/media/'||$2::text))", admin, media)
	mediaPreview, e = s.Preview(ctx, sh[:], "school", "site-media", media, "delete")
	if e != nil || mediaPreview.Allowed {
		t.Fatal("historical public media lost protection", mediaPreview, e)
	}
	var audits int
	db.QueryRow("SELECT count(*) FROM deletion_events WHERE center=$1", c).Scan(&audits)
	if audits < 30 {
		t.Fatalf("audit trail missing: %d", audits)
	}
}
