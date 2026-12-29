package academy

import (
	"arezo/internal/attendance"
	"arezo/internal/classroom"
	"arezo/internal/guardians"
	"arezo/internal/postgres"
	"arezo/internal/reports"
	"arezo/internal/tuition"
	"arezo/migrations"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"os"
	"strings"
	"testing"
	"time"

	_ "github.com/lib/pq"
)

func TestCourseInputValidation(t *testing.T) {
	v := CourseInput{RequestID: "00000000-0000-4000-8000-000000000001", Code: "C-00000000-0000-4000-8000-000000000001", Title: "دورهٔ طراحی", Teacher: "academy-test-00000000-0000-4000-8000-000000000001", StartsOn: "2026-12-26", EndsOn: "2027-01-26", Capacity: 2, SessionMinutes: 90, TotalMinutes: 1080, Fee: 12000000, SessionCount: 12, SessionFee: 1000000, CourseType: "semi_private"}
	if !v.valid() {
		t.Fatalf("uuid=%v code=%d title=%d teacher=%d dates=%v,%v,%s,%s capacity=%d minutes=%d fee=%d", uuid.MatchString(v.RequestID), len(v.Code), len(v.Title), len(v.Teacher), validDate(v.StartsOn), validDate(v.EndsOn), v.StartsOn, v.EndsOn, v.Capacity, v.SessionMinutes, v.Fee)
	}
}

func TestMahoorCourseLifecycle(t *testing.T) {
	url := os.Getenv("AREZO_TEST_DATABASE_URL")
	if url == "" {
		t.Skip("requires an isolated PostgreSQL database")
	}
	ctx := context.Background()
	db, err := sql.Open("postgres", url)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if err = migrations.Apply(ctx, db, false); err != nil {
		t.Fatal(err)
	}
	uid := func() string {
		var id string
		if err := db.QueryRow(`SELECT gen_random_uuid()::text`).Scan(&id); err != nil {
			t.Fatal(err)
		}
		return id
	}
	actor := func(role string) (string, []byte) {
		name := "academy-test-" + uid()
		var id int64
		if err := db.QueryRow(`INSERT INTO accounts(username,display_name,password_hash) VALUES($1,$1,'unused') RETURNING id`, name).Scan(&id); err != nil {
			t.Fatal(err)
		}
		if _, err := db.Exec(`INSERT INTO memberships(account_id,center,role) VALUES($1,'academy',$2)`, id, role); err != nil {
			t.Fatal(err)
		}
		h := sha256.Sum256([]byte(uid()))
		if _, err := db.Exec(`INSERT INTO sessions(token_hash,account_id,center,expires_at) VALUES($1,$2,'academy',now()+interval '1 hour')`, h[:], id); err != nil {
			t.Fatal(err)
		}
		return name, h[:]
	}
	_, admin := actor("admin")
	teacherName, teacher := actor("teacher")
	studentName, student := actor("student")
	guardianName, guardian := actor("guardian")
	var aliasAccount int64
	if err = db.QueryRow(`INSERT INTO accounts(username,display_name,password_hash) VALUES($1,'مدیر ماهور',crypt('mahoor-test-secret',gen_salt('bf',10))) RETURNING id`, "academy-login-"+uid()).Scan(&aliasAccount); err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(`INSERT INTO memberships(account_id,center,role) VALUES($1,'academy','admin')`, aliasAccount); err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(`INSERT INTO accounts(username,display_name,password_hash) VALUES('admin','مدیر هنرستان',crypt('school-test-secret',gen_salt('bf',10)))`); err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(`INSERT INTO memberships(account_id,center,role) SELECT id,'school','admin' FROM accounts WHERE username='admin'`); err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(`INSERT INTO academy_login_aliases(center,alias,account_id) VALUES('academy','admin',$1)`, aliasAccount); err != nil {
		t.Fatal(err)
	}
	login := postgres.Identity{DB: db}
	aliasToken := sha256.Sum256([]byte(uid()))
	if err = login.Issue(ctx, "admin", "mahoor-test-secret", "academy", aliasToken[:], time.Now().Add(time.Hour), "192.0.2.55"); err != nil {
		t.Fatal("academy alias login", err)
	}
	wrongToken := sha256.Sum256([]byte(uid()))
	if err = login.Issue(ctx, "admin", "school-test-secret", "academy", wrongToken[:], time.Now().Add(time.Hour), "192.0.2.55"); err == nil {
		t.Fatal("school password crossed into academy")
	}
	zone, _ := time.LoadLocation("Asia/Tehran")
	start := time.Now().In(zone).Format(time.DateOnly)
	end := time.Now().In(zone).AddDate(0, 1, 0).Format(time.DateOnly)
	date := time.Now().In(zone).AddDate(0, 0, 2).Format(time.DateOnly)
	s := Store{DB: db}
	input := CourseInput{RequestID: uid(), Code: "C-" + uid(), Title: "دورهٔ طراحی", Teacher: teacherName, StartsOn: start, EndsOn: end, Capacity: 2, SessionMinutes: 90, TotalMinutes: 1080, Fee: 12000000, SessionCount: 12, SessionFee: 1000000, CourseType: "semi_private"}
	if !input.valid() {
		t.Fatalf("invalid test input: uuid=%v code=%d title=%d teacher=%d dates=%v,%v,%s,%s capacity=%d minutes=%d fee=%d", uuid.MatchString(input.RequestID), len(input.Code), len(input.Title), len(input.Teacher), validDate(input.StartsOn), validDate(input.EndsOn), input.StartsOn, input.EndsOn, input.Capacity, input.SessionMinutes, input.Fee)
	}
	c1, err := s.Create(ctx, admin, "academy", input)
	if err != nil {
		t.Fatal("create course", err)
	}
	if c1.OfferingID == "" {
		t.Fatal("offering bridge missing")
	}
	c2, err := s.Create(ctx, admin, "academy", CourseInput{RequestID: uid(), Code: "C-" + uid(), Title: "دورهٔ نقاشی", Teacher: teacherName, StartsOn: start, EndsOn: end, Capacity: 2, SessionMinutes: 90, TotalMinutes: 1440, Fee: 9000000})
	if err != nil {
		t.Fatal("create overlapping course", err)
	}
	e1, err := s.Enroll(ctx, admin, "academy", c1.ID, EnrollmentInput{RequestID: uid(), Student: studentName, Discount: 1000000})
	if err != nil {
		t.Fatal("enroll first", err)
	}
	if _, err = s.Enroll(ctx, admin, "academy", c2.ID, EnrollmentInput{RequestID: uid(), Student: studentName}); err != nil {
		t.Fatal("enroll second", err)
	}
	if e1.Fee != 12000000 || e1.Discount != 1000000 {
		t.Fatal("course fee wrong", e1)
	}
	var invoices int
	if err = db.QueryRow(`SELECT count(*) FROM tuition_documents WHERE center='academy' AND enrollment_id=$1 AND action='issue' AND amount=$2`, e1.ID, c1.Fee).Scan(&invoices); err != nil || invoices != 1 {
		t.Fatal("course invoice missing", invoices, err)
	}
	if _, err = (tuition.Store{DB: db}).Read(ctx, student, "academy", e1.ID); err != nil {
		t.Fatal("trainee tuition access", err)
	}
	if _, err = (classroom.Postgres{DB: db}).Course(ctx, teacher, "academy", c1.OfferingID); err != nil {
		t.Fatal("trainer classroom access", err)
	}
	if _, err = (classroom.Postgres{DB: db}).Course(ctx, student, "academy", c1.OfferingID); err != nil {
		t.Fatal("trainee classroom access", err)
	}
	var studentID, guardianID int64
	if err = db.QueryRow(`SELECT id FROM accounts WHERE username=$1`, studentName).Scan(&studentID); err != nil {
		t.Fatal(err)
	}
	if err = db.QueryRow(`SELECT id FROM accounts WHERE username=$1`, guardianName).Scan(&guardianID); err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(`INSERT INTO guardian_links(center,guardian_id,student_id,kind,starts_on,ends_on,view_enrollment,view_units,view_attendance,view_learning) VALUES('academy',$1,$2,'father',$3,$4,true,true,true,true)`, guardianID, studentID, start, end); err != nil {
		t.Fatal(err)
	}
	if page, err := (guardians.Postgres{DB: db}).Annuals(ctx, guardian, "academy", studentName, 1); err != nil || page.Total != 2 {
		t.Fatal("family course access", page.Total, err)
	}
	session, err := s.CreateSession(ctx, admin, "academy", c1.ID, SessionInput{RequestID: uid(), Date: date, StartMinute: 540, EndMinute: 630})
	if err != nil {
		t.Fatal("publish course session", err)
	}
	if session.Students != 1 {
		t.Fatal("session roster", session.Students)
	}
	if page, err := (attendance.Postgres{DB: db}).List(ctx, teacher, "academy", attendance.Query{StartsOn: date, EndsOn: date, Page: 1}); err != nil || page.Total != 1 {
		t.Fatal("trainer attendance access", page.Total, err)
	}
	activity := classroom.ActivityInput{Title: "تمرین طراحی", Body: "طرح خود را تحویل دهید.", Kind: "assignment", OpensAt: start + "T00:00", DueAt: date + "T23:59", MaxScore: 2000, Weight: 1, FileIDs: []string{}}
	created, err := (classroom.Postgres{DB: db}).Save(ctx, teacher, "academy", c1.OfferingID, "", classroom.Command{RequestID: uid(), Action: "save", Value: activity})
	if err != nil {
		t.Fatal("trainer exercise draft", err)
	}
	if _, err = (classroom.Postgres{DB: db}).Save(ctx, teacher, "academy", c1.OfferingID, created.ID, classroom.Command{RequestID: uid(), Action: "publish", ExpectedRevision: 1, Reason: "انتشار تمرین"}); err != nil {
		t.Fatal("trainer exercise publication", err)
	}
	if board, err := (classroom.Postgres{DB: db}).Board(ctx, teacher, "academy", c1.OfferingID, 0, "", 1); err != nil || board.Total != 1 {
		t.Fatal("course grade roster", board.Total, err)
	}
	assessment := activity
	assessment.Kind = "assessment"
	assessment.Title = "ارزشیابی دوره"
	graded, err := (classroom.Postgres{DB: db}).Save(ctx, teacher, "academy", c1.OfferingID, "", classroom.Command{RequestID: uid(), Action: "save", Value: assessment})
	if err != nil {
		t.Fatal("trainer grade activity", err)
	}
	if _, err = (classroom.Postgres{DB: db}).Save(ctx, teacher, "academy", c1.OfferingID, graded.ID, classroom.Command{RequestID: uid(), Action: "publish", ExpectedRevision: 1, Reason: "انتشار ارزشیابی"}); err != nil {
		t.Fatal("trainer grade publication", err)
	}
	if _, err = (classroom.Postgres{DB: db}).Review(ctx, teacher, "academy", graded.ID, studentID, classroom.ReviewCommand{RequestID: uid(), Action: "grade", Status: "scored", Score: 1600, Feedback: "خوب"}); err != nil {
		t.Fatal("trainer grade draft", err)
	}
	if _, err = (classroom.Postgres{DB: db}).Review(ctx, teacher, "academy", graded.ID, studentID, classroom.ReviewCommand{RequestID: uid(), Action: "release", ExpectedRevision: 1, Reason: "انتشار نتیجه"}); err != nil {
		t.Fatal("trainer grade release", err)
	}
	if report, err := (reports.Service{Repository: reports.Postgres{DB: db}}).Learning(ctx, guardian, "academy", studentName, true, reports.Query{StartsOn: start, EndsOn: date, Page: 1}); err != nil || report.Summary.Assignments != 1 || report.Summary.Scored != 1 {
		t.Fatal("guardian exercise and released grade access", report.Summary, err)
	}
	var raw json.RawMessage
	if err = db.QueryRow(`SELECT plan_snapshot FROM calendar_publications WHERE center='academy' AND id=(SELECT publication_id FROM calendar_published_sessions WHERE center='academy' AND id=$1)`, session.ID).Scan(&raw); err != nil || !strings.Contains(string(raw), "instructorIds") {
		t.Fatal("session publication snapshot", err)
	}
}
