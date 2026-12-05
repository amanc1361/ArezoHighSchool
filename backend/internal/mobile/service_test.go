package mobile

import (
	"arezo/migrations"
	"context"
	"database/sql"
	"encoding/base64"
	"errors"
	_ "github.com/lib/pq"
	"os"
	"testing"
	"time"
)

func TestPhone(t *testing.T) {
	for _, input := range []string{"۰۹۱۲۳۴۵۶۷۸۹", "+۹۸۹۱۲۳۴۵۶۷۸۹", "0098 9123456789"} {
		if Phone(input) != "09123456789" {
			t.Fatal(input)
		}
	}
}
func TestMobileLifecycle(t *testing.T) {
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
	s, e := New(db, base64.StdEncoding.EncodeToString(make([]byte, 32)), "manager", true)
	if e != nil {
		t.Fatal(e)
	}
	exec := func(q string, args ...any) {
		t.Helper()
		if _, e := db.Exec(q, args...); e != nil {
			t.Fatal(e)
		}
	}
	var old string
	if e = db.QueryRow("SELECT provider FROM sms_settings").Scan(&old); e != nil {
		t.Fatal(e)
	}
	exec("UPDATE sms_settings SET provider='local'")
	defer exec("UPDATE sms_settings SET provider=$1", old)
	const phone = "09000009001"
	const username = "mobile-lifecycle-test"
	cleanup := func() {
		exec("DELETE FROM otp_requests WHERE mobile=$1", phone)
		exec("DELETE FROM memberships WHERE account_id=(SELECT id FROM accounts WHERE username=$1)", username)
		exec("DELETE FROM accounts WHERE username=$1", username)
	}
	cleanup()
	defer cleanup()
	request := func(purpose string) (string, string) {
		t.Helper()
		id, e := s.Request(ctx, Request{phone, "school", purpose}, "")
		if e != nil {
			t.Fatal(e)
		}
		var sealed []byte
		if e = db.QueryRow("SELECT payload FROM sms_queue WHERE request_id=$1", id).Scan(&sealed); e != nil {
			t.Fatal(e)
		}
		code, e := s.open(sealed)
		if e != nil {
			t.Fatal(e)
		}
		return id, code
	}
	id, code := request("register")
	if _, e = s.Request(ctx, Request{phone, "school", "register"}, ""); !errors.Is(e, Limited) {
		t.Fatal(e)
	}
	p := Confirm{id, code, username, "Mobile-demo-1405", "هنرجو"}
	if e = s.Confirm(ctx, p, ""); e != nil {
		t.Fatal(e)
	}
	if e = s.Confirm(ctx, p, ""); !errors.Is(e, Denied) {
		t.Fatal("replay", e)
	}
	exec("INSERT INTO sessions(token_hash,account_id,center,expires_at) SELECT $1,id,'school',$2 FROM accounts WHERE username=$3", sessionHash("old-session"), time.Now().Add(time.Hour), username)
	exec("UPDATE otp_requests SET issued=now()-interval '2 minutes' WHERE mobile=$1", phone)
	id, code = request("reset")
	if e = s.Confirm(ctx, Confirm{ID: id, Code: "xxxxxx", Password: "Another-demo-1405"}, ""); !errors.Is(e, Denied) {
		t.Fatal(e)
	}
	if e = s.Confirm(ctx, Confirm{ID: id, Code: code, Password: "Another-demo-1405"}, ""); e != nil {
		t.Fatal(e)
	}
	var ok bool
	if e = db.QueryRow("SELECT password_hash=crypt('Another-demo-1405',password_hash) AND NOT EXISTS(SELECT FROM sessions WHERE account_id=a.id) FROM accounts a WHERE username=$1", username).Scan(&ok); e != nil || !ok {
		t.Fatal(ok, e)
	}
	if _, e = s.Settings(ctx, "old-session"); !errors.Is(e, Denied) {
		t.Fatal(e)
	}
}
