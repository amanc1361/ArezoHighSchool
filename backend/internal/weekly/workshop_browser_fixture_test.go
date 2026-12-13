package weekly

import (
	"arezo/internal/attendance"
	"context"
	"database/sql"
	"encoding/json"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestWorkshopBrowserFixture(t *testing.T) {
	if os.Getenv("AREZO_WORKSHOP_BROWSER_FIXTURE_FILE") == "" {
		t.Skip("explicit isolated browser fixture only")
	}
	target, e := url.Parse(os.Getenv("AREZO_TEST_DATABASE_URL"))
	if e != nil || os.Getenv("AREZO_ISOLATED_TESTS") != "true" || target.Hostname() != "127.0.0.1" || target.Port() != "15439" || !strings.HasPrefix(target.Path, "/arezo_phase6_") {
		t.Fatal("historical fixture requires the dedicated phase6 acceptance database")
	}
	workshopScenario(t, true)
}

// Arrange an internally dated historical snapshot without changing runtime time,
// weakening publication guards, or updating any immutable published snapshot.
func seedWorkshopBrowserSession(t *testing.T, db *sql.DB, c, source, admin, teacher, coTeacher, student string) {
	t.Helper()
	ctx := context.Background()
	loc, e := time.LoadLocation("Asia/Tehran")
	if e != nil {
		t.Fatal(e)
	}
	now := time.Now().In(loc)
	day := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, loc)
	for day.Weekday() != time.Saturday {
		day = day.AddDate(0, 0, -1)
	}
	if !day.Add(11*time.Hour + 15*time.Minute).Before(now) {
		day = day.AddDate(0, 0, -7)
	}
	date := day.Format("2006-01-02")
	starts, ends := day.Add(8*time.Hour), day.Add(11*time.Hour+15*time.Minute)
	tx, e := db.BeginTx(ctx, nil)
	if e != nil {
		t.Fatal(e)
	}
	defer tx.Rollback()
	var publication, id string
	e = tx.QueryRowContext(ctx, `INSERT INTO calendar_publications(center,plan_id,year_id,title,plan_revision,plan_snapshot,starts_on,ends_on,timezone,actor_id,reason,published_at)
 SELECT p.center,p.plan_id,p.year_id,'کارگاه تاریخی ساختگی برای پذیرش رابط',p.plan_revision,p.plan_snapshot,$3::date,$3::date,p.timezone,p.actor_id,'دادهٔ تاریخی مستقل آزمون مرورگر',$4::timestamptz-interval '1 hour' FROM calendar_publications p JOIN calendar_published_sessions s ON s.center=p.center AND s.publication_id=p.id WHERE s.center=$1 AND s.id=$2 RETURNING id`, c, source, date, starts).Scan(&publication)
	// INSERT RETURNING uses the destination column, not the source alias.
	if e != nil {
		t.Fatal(e)
	}
	e = tx.QueryRowContext(ctx, `INSERT INTO calendar_published_sessions(center,publication_id,year_id,entry_id,offering_id,class_id,space_id,session_date,start_minute,end_minute,teaching_minutes,starts_at,ends_at,lesson_kind,snapshot)
 SELECT center,$3,year_id,entry_id,offering_id,class_id,space_id,$4::date,start_minute,end_minute,teaching_minutes,$5,$6,lesson_kind,jsonb_set(snapshot,'{date}',to_jsonb($4::text)) FROM calendar_published_sessions WHERE center=$1 AND id=$2 RETURNING id`, c, source, publication, date, starts, ends).Scan(&id)
	if e != nil {
		t.Fatal(e)
	}
	for _, q := range []string{
		`INSERT INTO calendar_published_instructors SELECT center,$3,year_id,instructor_id,account_id FROM calendar_published_instructors WHERE center=$1 AND session_id=$2`,
		`INSERT INTO calendar_published_students SELECT center,$3,account_id FROM calendar_published_students WHERE center=$1 AND session_id=$2`,
	} {
		if _, e = tx.ExecContext(ctx, q, c, source, id); e != nil {
			t.Fatal(e)
		}
	}
	if _, e = tx.ExecContext(ctx, `INSERT INTO calendar_reservations(center,session_id,kind,resource_key,starts_at,ends_at) SELECT center,$3,kind,resource_key,$4,$5 FROM calendar_reservations WHERE center=$1 AND session_id=$2`, c, source, id, starts, ends); e != nil {
		t.Fatal(e)
	}
	if _, e = tx.ExecContext(ctx, `INSERT INTO calendar_publication_events(center,publication_id,actor_id,action,reason,revision) SELECT center,id,actor_id,'publish',reason,revision FROM calendar_publications WHERE center=$1 AND id=$2`, c, publication); e != nil {
		t.Fatal(e)
	}
	if e = tx.Commit(); e != nil {
		t.Fatal(e)
	}
	var marks int
	if e = db.QueryRow("SELECT count(*) FROM attendance_marks WHERE center=$1 AND session_id=$2", c, id).Scan(&marks); e != nil || marks != 0 {
		t.Fatal("fixture must start unmarked", marks, e)
	}
	// Read with ordinary time.Now, never the injected attendance test clock.
	var hash []byte
	if e = db.QueryRow("SELECT token_hash FROM sessions WHERE center=$1 AND account_id=(SELECT id FROM accounts WHERE username=$2) ORDER BY expires_at DESC LIMIT 1", c, teacher).Scan(&hash); e != nil {
		t.Fatal(e)
	}
	detail, e := (attendance.Service{Repository: attendance.Postgres{DB: db}}).Detail(ctx, hash, c, id, "", 1, 1)
	if e != nil || !detail.Session.CanRecord || !detail.Session.CanFinalize || detail.Session.Marked != 0 || detail.Students.Total != 18 {
		t.Fatal("ordinary clock editable historical register", detail, e)
	}
	output := os.Getenv("AREZO_WORKSHOP_BROWSER_FIXTURE_FILE")
	if !filepath.IsAbs(output) || filepath.Dir(output) != "/tmp" {
		t.Fatal("fixture metadata must be directly under /tmp")
	}

	var yearID, offeringID, lateStudent, parent string
	if e = db.QueryRow("SELECT year_id::text,offering_id::text FROM calendar_published_sessions WHERE center=$1 AND id=$2", c, id).Scan(&yearID, &offeringID); e != nil {
		t.Fatal(e)
	}
	if os.Getenv("AREZO_WORKSHOP_REPORT_ACCEPTANCE") == "true" {
		if e = db.QueryRow("SELECT username FROM accounts WHERE id=$1", detail.Students.Items[1].AccountID).Scan(&lateStudent); e != nil {
			t.Fatal(e)
		}
		parent = c + "-parent"
		if _, e = db.Exec("INSERT INTO accounts(username,display_name,password_hash) VALUES($1,'ولی آزمایشی کارگاه',crypt('Arezo-demo-1405',gen_salt('bf',10)))", parent); e != nil {
			t.Fatal(e)
		}
		if _, e = db.Exec("INSERT INTO memberships(account_id,center,role) SELECT id,$2,'guardian' FROM accounts WHERE username=$1", parent, c); e != nil {
			t.Fatal(e)
		}
		if _, e = db.Exec("UPDATE memberships SET grants=grants||ARRAY['guardians.manage','guardians.view'] WHERE center=$1 AND account_id=(SELECT id FROM accounts WHERE username=$2)", c, admin); e != nil {
			t.Fatal(e)
		}
	}
	if os.Getenv("AREZO_NOTIFICATION_ACCEPTANCE") == "true" {
		if _, e = db.Exec("UPDATE memberships SET grants=grants||ARRAY['notifications.manage'] WHERE center=$1 AND account_id=(SELECT id FROM accounts WHERE username=$2)", c, admin); e != nil {
			t.Fatal(e)
		}
		if _, e = db.Exec("UPDATE accounts SET mobile='09'||lpad(id::text,9,'0') WHERE id IN(SELECT account_id FROM memberships WHERE center=$1) AND username<>$2", c, parent); e != nil {
			t.Fatal(e)
		}
	}
	if os.Getenv("AREZO_TUITION_ACCEPTANCE") == "true" {
		if _, e = db.Exec("UPDATE memberships SET grants=grants||ARRAY['finance.view','tuition.manage','payments.record','payments.correct'] WHERE center=$1 AND account_id=(SELECT id FROM accounts WHERE username=$2)", c, admin); e != nil {
			t.Fatal(e)
		}
		if _, e = db.Exec("UPDATE memberships SET grants=grants||ARRAY['finance.view'] WHERE center=$1 AND account_id=(SELECT id FROM accounts WHERE username=$2)", c, teacher); e != nil {
			t.Fatal(e)
		}
	}
	raw, _ := json.Marshal(map[string]any{"parent": parent, "lateStudent": lateStudent, "yearId": yearID, "offeringId": offeringID, "center": c, "user": admin, "teacher": teacher, "coTeacher": coTeacher, "student": student, "sessionId": id, "publicationId": publication, "date": date, "teachingMinutes": 180, "teacherMinutes": 540, "students": 18})
	if e = os.WriteFile(output, raw, 0600); e != nil {
		t.Fatal(e)
	}
}
