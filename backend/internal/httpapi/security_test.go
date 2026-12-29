package httpapi_test

import (
	"arezo/internal/httpapi"
	"arezo/internal/identity"
	"arezo/internal/postgres"
	"arezo/migrations"
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	neturl "net/url"
	"os"
	"strings"
	"testing"
	"time"
)

// TestPrivilegeEscalationAndLoginLockout covers the two backend security
// fixes: a delegated members.manage holder (not the main admin, role
// 'admin') cannot grant the admin role or full permissions, elevate anyone
// above their own level, modify the main admin, or reset the main admin's
// password; and repeated login failures temporarily lock the account and
// the client IP.
func TestPrivilegeEscalationAndLoginLockout(t *testing.T) {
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
	users := []string{"sec.delegate", "sec.full", "sec.victim", "sec.created"}
	cleanup := func() {
		for _, user := range users {
			db.Exec(`DELETE FROM sessions WHERE account_id IN (SELECT id FROM accounts WHERE username=$1)`, user)
			db.Exec(`DELETE FROM memberships WHERE account_id IN (SELECT id FROM accounts WHERE username=$1)`, user)
			db.Exec(`DELETE FROM accounts WHERE username=$1`, user)
		}
		db.Exec(`DELETE FROM auth_rate_limits`)
	}
	cleanup()
	defer cleanup()

	router := httpapi.New(identity.New(postgres.Identity{DB: db}, time.Hour), false)
	call := func(method, path, body, ip string, c *http.Cookie, status int) *httptest.ResponseRecorder {
		t.Helper()
		r := httptest.NewRequest(method, path, strings.NewReader(body))
		r.Header.Set("Content-Type", "application/json")
		r.RemoteAddr = ip + ":1234"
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
	const ip = "198.51.100.23"
	login := func(username, password string, status int) *http.Cookie {
		t.Helper()
		w := call("POST", "/api/session",
			fmt.Sprintf(`{"username":%q,"password":%q,"center":"school"}`, username, password), ip, nil, status)
		if status != 204 {
			return nil
		}
		return w.Result().Cookies()[0]
	}
	admin := login("manager", "Arezo-demo-1405", 204)
	const path = "/api/centers/school/members"
	create := func(username, mobile string) {
		t.Helper()
		call("POST", path, fmt.Sprintf(
			`{"name":"کاربر امنیتی","username":%q,"mobile":%q,"role":"student","password":"Sec-demo-1405","confirmation":"Sec-demo-1405"}`,
			username, mobile), ip, admin, 204)
	}
	create("sec.delegate", "09000009101")
	create("sec.full", "09000009102")
	create("sec.victim", "09000009103")

	directory := func(user string) identity.Directory {
		t.Helper()
		var d identity.Directory
		if err := json.Unmarshal(call("GET", path+"?q="+neturl.QueryEscape(user), "", ip, admin, 200).Body.Bytes(), &d); err != nil {
			t.Fatal(err)
		}
		return d
	}
	current := func(user string) identity.Member {
		t.Helper()
		for _, m := range directory(user).Members {
			if m.Username == user {
				return m
			}
		}
		t.Fatalf("missing member %s", user)
		return identity.Member{}
	}
	yes := true
	modify := func(user string, c *http.Cookie, role string, grants []string, status int) {
		t.Helper()
		change := identity.AccessChange{Role: role, Active: &yes, Grants: grants, Revision: current(user).Revision}
		body, _ := json.Marshal(change)
		call("PUT", path+"/"+user, string(body), ip, c, status)
	}
	reset := func(user string, c *http.Cookie, password string, status int) {
		t.Helper()
		call("PUT", path+"/"+user+"/password",
			fmt.Sprintf(`{"password":%q,"confirmation":%q}`, password, password), ip, c, status)
	}

	// The main admin delegates member management to sec.delegate and even
	// grants sec.full every permission in the catalog (without the admin
	// role). Neither may turn that into main-admin power.
	delegateGrants := []string{"members.manage", "members.view", "members.invite", "roles.manage"}
	// The delegate also holds everything the student role holds, so
	// managing students is within their own level.
	for _, role := range directory("sec.delegate").Roles {
		if role.Code == "student" {
			delegateGrants = append(delegateGrants, role.Grants...)
		}
	}
	modify("sec.delegate", admin, "deputy", delegateGrants, 204)
	var allGrants []string
	for _, p := range directory("sec.full").Permissions {
		allGrants = append(allGrants, p.Code)
	}
	if len(allGrants) < 10 {
		t.Fatalf("permission catalog too small: %v", allGrants)
	}
	modify("sec.full", admin, "deputy", allGrants, 204)
	delegate := login("sec.delegate", "Sec-demo-1405", 204)
	full := login("sec.full", "Sec-demo-1405", 204)
	login("sec.victim", "Sec-demo-1405", 204)

	// No self-elevation, no elevation of others above the actor's level.
	modify("sec.delegate", delegate, "admin", delegateGrants, 403)
	modify("sec.delegate", delegate, "deputy", append(append([]string{}, delegateGrants...), "finance.view"), 403)
	modify("sec.victim", delegate, "admin", []string{}, 403)
	modify("sec.victim", delegate, "student", []string{"finance.view"}, 403)
	// Within the delegate's own level is still allowed.
	modify("sec.victim", delegate, "student", []string{"members.view"}, 204)
	modify("sec.victim", delegate, "student", []string{}, 204)
	// The main admin cannot be modified or demoted by a delegate.
	modify("manager", delegate, "deputy", []string{}, 403)
	modify("manager", full, "deputy", []string{}, 403)

	// Full permissions / admin role are main-admin only, even for a member
	// who personally holds every permission.
	modify("sec.victim", full, "deputy", allGrants, 403)
	modify("sec.full", full, "admin", allGrants, 403)
	roleBody, _ := json.Marshal(identity.NewRole{Title: "نقش کامل آزمایشی", Grants: allGrants})
	call("POST", "/api/centers/school/roles", string(roleBody), ip, full, 403)
	call("POST", path, `{"name":"مدیر تازه","username":"sec.created","mobile":"09000009104","role":"admin","password":"Sec-demo-1405","confirmation":"Sec-demo-1405"}`, ip, full, 403)
	// A delegate may still create a member within their own level.
	call("POST", path, `{"name":"هنرجوی تازه","username":"sec.created","mobile":"09000009104","role":"student","password":"Sec-demo-1405","confirmation":"Sec-demo-1405"}`, ip, delegate, 204)

	// Password resets: never the main admin, never someone above the
	// actor's level, never the actor themselves through this endpoint.
	reset("manager", delegate, "Taken-over-1405", 403)
	reset("manager", full, "Taken-over-1405", 403)
	reset("sec.full", delegate, "Taken-over-1405", 403)
	reset("sec.delegate", delegate, "Taken-over-1405", 403)
	reset("sec.victim", delegate, "Victim-new-1405", 204)
	login("sec.victim", "Victim-new-1405", 204)
	// The main admin can still grant the admin role and take it back.
	modify("sec.victim", admin, "admin", []string{}, 204)
	modify("sec.victim", admin, "student", []string{}, 204)

	// Login lockout per account: alternating username/mobile identifiers
	// share one counter; the fifth failure locks, and even the correct
	// password is refused (429, Persian message) until the lock expires
	// or a manager resets the password.
	for i, identifier := range []string{"sec.victim", "09000009103", "sec.victim", "09000009103"} {
		_ = i
		login(identifier, "wrong-password", 401)
	}
	w := call("POST", "/api/session", `{"username":"sec.victim","password":"wrong-password","center":"school"}`, ip, nil, 429)
	if !strings.Contains(w.Body.String(), "قفل") {
		t.Fatalf("lockout message not Persian: %s", w.Body.String())
	}
	if w.Header().Get("Retry-After") == "" {
		t.Fatal("missing Retry-After on lockout")
	}
	login("sec.victim", "Victim-new-1405", 429)
	reset("sec.victim", admin, "Victim-final-1405", 204)
	login("sec.victim", "Victim-final-1405", 204)

	// Login lockout per IP: failures across many unknown accounts lock
	// the address, without locking the account from another address.
	const attackerIP = "198.51.100.99"
	for i := 1; i < 30; i++ {
		call("POST", "/api/session",
			fmt.Sprintf(`{"username":"sec.unknown%d","password":"wrong-password","center":"school"}`, i),
			attackerIP, nil, 401)
	}
	call("POST", "/api/session", `{"username":"sec.unknown30","password":"wrong-password","center":"school"}`, attackerIP, nil, 429)
	call("POST", "/api/session", `{"username":"sec.victim","password":"Victim-final-1405","center":"school"}`, attackerIP, nil, 429)
	login("sec.victim", "Victim-final-1405", 204)
}
