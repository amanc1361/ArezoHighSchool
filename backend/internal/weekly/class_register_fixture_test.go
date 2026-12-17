package weekly

import (
	"database/sql"
	"encoding/json"
	"net/url"
	"os"
	"testing"
)

// This explicit fixture is never run against the user's active database.
func TestClassRegisterBrowserFixture(t *testing.T) {
	file := os.Getenv("AREZO_REGISTER_FIXTURE_FILE")
	if file == "" {
		t.Skip("explicit class register acceptance only")
	}
	target, err := url.Parse(os.Getenv("AREZO_TEST_DATABASE_URL"))
	if err != nil || os.Getenv("AREZO_ISOLATED_TESTS") != "true" || target.Hostname() != "127.0.0.1" || target.Port() != "15449" || target.Path != "/arezo_register_acceptance" || file != "/tmp/arezo-register-fixture.json" {
		t.Fatal("requires the dedicated register acceptance database and metadata file")
	}
	t.Setenv("AREZO_WORKSHOP_BROWSER_FIXTURE_FILE", file)
	workshopScenario(t, true)
	raw, err := os.ReadFile(file)
	if err != nil {
		t.Fatal(err)
	}
	f := map[string]any{}
	if err = json.Unmarshal(raw, &f); err != nil {
		t.Fatal(err)
	}
	db, err := sql.Open("postgres", os.Getenv("AREZO_TEST_DATABASE_URL"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	c, session, teacher, off := f["center"].(string), f["sessionId"].(string), f["teacher"].(string), f["offeringId"].(string)
	exec := func(q string, args ...any) {
		t.Helper()
		if _, err := db.Exec(q, args...); err != nil {
			t.Fatal(err)
		}
	}
	// Extend this new snapshot to 36 to exercise audiences beyond page one.
	exec(`WITH added AS (INSERT INTO accounts(username,display_name,password_hash)
 SELECT $1||'-register-'||n,'هنرجوی دفتر '||lpad(n::text,2,'0'), 'unused' FROM generate_series(19,36) n RETURNING id)
 INSERT INTO calendar_published_students(center,session_id,account_id) SELECT $1,$2,id FROM added`, c, session)
	for i := 1; i <= 2; i++ {
		var id string
		err = db.QueryRow(`INSERT INTO calendar_published_sessions(center,publication_id,year_id,entry_id,offering_id,class_id,space_id,session_date,start_minute,end_minute,teaching_minutes,starts_at,ends_at,lesson_kind,snapshot)
 SELECT center,publication_id,year_id,gen_random_uuid(),offering_id,class_id,space_id,session_date-$3::int,start_minute,end_minute,teaching_minutes,starts_at-($3::int*interval '1 day'),ends_at-($3::int*interval '1 day'),lesson_kind,snapshot FROM calendar_published_sessions WHERE center=$1 AND id=$2 RETURNING id::text`, c, session, i).Scan(&id)
		if err != nil {
			t.Fatal(err)
		}
		exec(`INSERT INTO calendar_published_instructors SELECT center,$3,year_id,instructor_id,account_id FROM calendar_published_instructors WHERE center=$1 AND session_id=$2`, c, session, id)
		exec(`INSERT INTO calendar_published_students SELECT center,$3,account_id FROM calendar_published_students WHERE center=$1 AND session_id=$2`, c, session, id)
	}
	activities := []string{}
	for i, title := range []string{"طراحی مقدماتی", "ترکیب‌بندی", "رنگ‌شناسی", "اجرای عملی", "ارائهٔ اثر"} {
		var id string
		err = db.QueryRow(`INSERT INTO learning_activities(center,offering_id,title,body,kind,module_index,module_title,opens_at,due_at,audience_on,timezone,max_score,weight,actor_id)
 SELECT $1,$2,$3,'ارزیابی نمایشی مستقل','assessment',0,'',now()-interval '14 days',now()-($4::int*interval '1 day'),current_date-14,'Asia/Tehran',2000,1,id FROM accounts WHERE username=$5 RETURNING id::text`, c, off, title, i+1, teacher).Scan(&id)
		if err != nil {
			t.Fatal(err)
		}
		exec(`INSERT INTO learning_audience SELECT p.center,$3,p.account_id,a.display_name FROM calendar_published_students p JOIN accounts a ON a.id=p.account_id WHERE p.center=$1 AND p.session_id=$2`, c, session, id)
		exec(`UPDATE learning_activities SET state='published',revision=2 WHERE center=$1 AND id=$2`, c, id)
		activities = append(activities, id)
	}
	f["activityIds"], f["students"] = activities, 36
	raw, _ = json.Marshal(f)
	if err = os.WriteFile(file, raw, 0600); err != nil {
		t.Fatal(err)
	}
}
