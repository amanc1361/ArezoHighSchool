package httpapi_test

import (
	"arezo/internal/httpapi"
	"arezo/internal/identity"
	"arezo/internal/mobile"
	"arezo/internal/postgres"
	"arezo/migrations"
	"context"
	"database/sql"
	"encoding/base64"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"
)

func TestPasswordAndDirectMemberAdministration(t *testing.T) {
	url := os.Getenv("AREZO_TEST_DATABASE_URL")
	if url == "" {
		t.Skip("requires isolated database")
	}
	db, err := sql.Open("postgres", url)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if err = migrations.Apply(context.Background(), db, true); err != nil {
		t.Fatal(err)
	}
	const user = "credential.test"
	defer func() {
		db.Exec(`DELETE FROM mobile_invitations WHERE username=$1`, user)
		db.Exec(`DELETE FROM mobile_invitations WHERE username='credential.next'`)
		db.Exec(`DELETE FROM sessions WHERE account_id=(SELECT id FROM accounts WHERE username=$1)`, user)
		db.Exec(`DELETE FROM memberships WHERE account_id=(SELECT id FROM accounts WHERE username=$1)`, user)
		db.Exec(`DELETE FROM accounts WHERE username=$1`, user)
	}()
	router := httpapi.New(identity.New(postgres.Identity{DB: db}, time.Hour), false)
	call := func(method, path, body string, c *http.Cookie, status int) *httptest.ResponseRecorder {
		t.Helper()
		r := httptest.NewRequest(method, path, strings.NewReader(body))
		r.Header.Set("Content-Type", "application/json")
		if c != nil {
			r.AddCookie(c)
		}
		w := httptest.NewRecorder()
		router.ServeHTTP(w, r)
		if w.Code != status {
			t.Fatalf("%s %s: %d %s", method, path, w.Code, w.Body.String())
		}
		return w
	}
	login := func(username, password string, status int) *http.Cookie {
		w := call("POST", "/api/session", `{"username":"`+username+`","password":"`+password+`","center":"school"}`, nil, status)
		if status != 204 {
			return nil
		}
		return w.Result().Cookies()[0]
	}
	admin := login("manager", "Arezo-demo-1405", 204)
	teacher := login("roya", "Arezo-demo-1405", 204)
	const path = "/api/centers/school/members"
	const create = `{"name":"حساب آزمایشی","username":"credential.test","role":"student","password":"First-secret-1405","confirmation":"First-secret-1405"}`
	if _, err = db.Exec(`INSERT INTO mobile_invitations(mobile,center,username,display_name,password_hash,issued_by) VALUES('09999999999','school',$1,'حساب آزمایشی','unused','manager')`, user); err != nil {
		t.Fatal(err)
	}
	if body := call("GET", path, "", admin, 200).Body.String(); !strings.Contains(body, `"pending":[{"username":"credential.test"`) {
		t.Fatalf("pending invitation missing: %s", body)
	}
	call("POST", path, create, teacher, 403)
	call("POST", path, strings.Replace(create, `"confirmation":"First-secret-1405"`, `"confirmation":"different"`, 1), admin, 422)
	call("POST", path, create, admin, 204)
	var consumed bool
	if err = db.QueryRow(`SELECT deleted_at IS NOT NULL FROM mobile_invitations WHERE username=$1`, user).Scan(&consumed); err != nil || !consumed {
		t.Fatalf("invitation not consumed: %v", err)
	}
	mobileService, err := mobile.New(db, base64.StdEncoding.EncodeToString(make([]byte, 32)), "manager", true)
	if err != nil {
		t.Fatal(err)
	}
	if err = mobileService.Invite(context.Background(), admin.Value, mobile.Invitation{Center: "school", Role: "student", Mobile: "09999999999", Name: "دعوت تازه", Username: "credential.next", Password: "Another-demo-1405"}); err != nil {
		t.Fatalf("reuse of consumed invitation mobile: %v", err)
	}
	call("POST", path, create, admin, 409)
	var active bool
	var mobile sql.NullString
	if err = db.QueryRow(`SELECT m.active,a.mobile FROM accounts a JOIN memberships m ON m.account_id=a.id WHERE a.username=$1 AND m.center='school'`, user).Scan(&active, &mobile); err != nil || !active || mobile.Valid {
		t.Fatalf("direct account state: %v %v %v", active, mobile, err)
	}
	member := login(user, "First-secret-1405", 204)
	previous := login(user, "First-secret-1405", 204)
	const own = "/api/centers/school/password"
	call("PUT", own, `{"currentPassword":"wrong","password":"Second-secret-1405","confirmation":"Second-secret-1405"}`, member, 403)
	call("PUT", own, `{"currentPassword":"First-secret-1405","password":"Second-secret-1405","confirmation":"different"}`, member, 422)
	call("PUT", own, `{"currentPassword":"First-secret-1405","password":"Second-secret-1405","confirmation":"Second-secret-1405"}`, member, 204)
	call("GET", "/api/centers/school/workspace", "", previous, 403)
	login(user, "First-secret-1405", 401)
	other := login(user, "Second-secret-1405", 204)
	call("GET", "/api/centers/school/workspace", "", member, 200)
	const reset = `{"password":"Third-secret-1405","confirmation":"Third-secret-1405"}`
	call("PUT", path+"/"+user+"/password", reset, teacher, 403)
	call("PUT", "/api/centers/academy/members/"+user+"/password", reset, admin, 403)
	call("PUT", path+"/"+user+"/password", reset, admin, 204)
	call("GET", "/api/centers/school/workspace", "", other, 403)
	login(user, "Second-secret-1405", 401)
	login(user, "Third-secret-1405", 204)
}
