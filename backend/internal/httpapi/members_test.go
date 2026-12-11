package httpapi_test

import (
	"arezo/internal/httpapi"
	"arezo/internal/identity"
	"arezo/internal/postgres"
	"arezo/migrations"
	"context"
	"database/sql"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	neturl "net/url"
	"os"
	"strings"
	"testing"
	"time"
)

func TestMemberAdministration(t *testing.T) {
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
	login := func(user string) *http.Cookie {
		return call("POST", "/api/session", `{"username":"`+user+`","password":"Arezo-demo-1405","center":"school"}`, nil, 204).Result().Cookies()[0]
	}
	admin := login("manager")
	student := login("sara")
	const path = "/api/centers/school/members"
	call("GET", path, "", student, 403)
	call("GET", "/api/centers/academy/members", "", admin, 403)
	current := func(user string) identity.Member {
		t.Helper()
		var d identity.Directory
		if err := json.Unmarshal(call("GET", path+"?q="+neturl.QueryEscape(user), "", admin, 200).Body.Bytes(), &d); err != nil {
			t.Fatal(err)
		}
		for _, m := range d.Members {
			if m.Username == user {
				return m
			}
		}
		t.Fatal("missing member")
		return identity.Member{}
	}
	modify := func(user string, c *http.Cookie, p identity.AccessChange, status int) {
		b, _ := json.Marshal(p)
		call("PUT", path+"/"+user, string(b), c, status)
	}
	yes, no := true, false

	var results identity.Directory
	if e := json.Unmarshal(call("GET", path+"?q=سارا&page=1", "", admin, 200).Body.Bytes(), &results); e != nil {
		t.Fatal(e)
	}
	if results.Total != 1 || len(results.Members) != 1 || results.Members[0].Username != "sara" {
		t.Fatalf("search: %+v", results)
	}
	if e := json.Unmarshal(call("GET", path+"?page=2", "", admin, 200).Body.Bytes(), &results); e != nil {
		t.Fatal(e)
	}
	if len(results.Members) != min(10, max(0, results.Total-10)) || results.Total < 2 {
		t.Fatalf("paging: %+v", results)
	}
	m := current("sara")
	restore := identity.AccessChange{Role: m.Role, Active: &m.Active, Grants: m.Grants}
	defer func() { restore.Revision = current("sara").Revision; modify("sara", admin, restore, 204) }()

	call("POST", "/api/centers/school/roles", `{"title":"مسئول آموزش آزمایشی","grants":["members.view"]}`, student, 403)
	call("POST", "/api/centers/school/roles", `{"title":"مسئول آموزش آزمایشی","grants":["members.view"]}`, admin, 204)
	var customRole string
	if e := db.QueryRow("SELECT code FROM roles WHERE title='مسئول آموزش آزمایشی' AND center='school'").Scan(&customRole); e != nil {
		t.Fatal(e)
	}
	defer func() {
		db.Exec("DELETE FROM role_permissions WHERE role=$1", customRole)
		db.Exec("DELETE FROM roles WHERE code=$1", customRole)
	}()
	custom := identity.AccessChange{Role: customRole, Active: &yes, Grants: []string{}, Revision: m.Revision}
	modify("sara", admin, custom, 204)
	call("GET", path, "", student, 200)
	custom.Role = m.Role
	custom.Grants = m.Grants
	custom.Revision = current("sara").Revision
	modify("sara", admin, custom, 204)
	m = current("sara")
	change := identity.AccessChange{Role: "deputy", Active: &yes, Grants: []string{"finance.view"}, Revision: m.Revision}
	modify("sara", student, change, 403)
	modify("sara", admin, change, 204)
	modify("sara", admin, change, 409)
	w := call("GET", "/api/centers/school/workspace", "", student, 200)
	if !strings.Contains(w.Body.String(), "finance.view") || !strings.Contains(w.Body.String(), "deputy") {
		t.Fatal(w.Body.String())
	}

	change.Revision = current("sara").Revision
	change.Grants = []string{"finance.view", "members.view"}
	modify("sara", admin, change, 204)
	call("GET", path, "", student, 200)
	change.Revision = current("sara").Revision
	change.Grants = []string{"finance.view"}
	modify("sara", admin, change, 204)
	call("GET", path, "", student, 403)
	change.Revision = current("sara").Revision
	change.Grants = []string{"invalid.permission"}
	modify("sara", admin, change, 422)
	change.Grants = []string{}
	change.Active = &no
	modify("sara", admin, change, 204)
	call("GET", "/api/centers/school/workspace", "", student, 403)
	var recorded bool
	if err = db.QueryRow(`SELECT EXISTS(SELECT FROM membership_history h JOIN accounts a ON a.id=h.account_id
 WHERE a.username='sara' AND center='school' AND changed_by='manager' AND old_grants=ARRAY['finance.view'] AND new_active=false)`).Scan(&recorded); err != nil || !recorded {
		t.Fatalf("missing audit: %v", err)
	}
	change.Revision = current("manager").Revision
	modify("manager", admin, change, 409)
}
