package httpapi_test

import (
	"context"
	"database/sql"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"arezo/internal/httpapi"
	"arezo/internal/identity"
	"arezo/internal/postgres"
	"arezo/migrations"
	_ "github.com/lib/pq"
)

func TestCenterSession(t *testing.T) {
	url := os.Getenv("AREZO_TEST_DATABASE_URL")
	if url == "" {
		t.Skip("requires isolated test database")
	}
	db, err := sql.Open("postgres", url)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	ctx := context.Background()
	for i := 0; i < 2; i++ {
		if err = migrations.Apply(ctx, db, true); err != nil {
			t.Fatal(err)
		}
	}
	router := httpapi.New(identity.New(postgres.Identity{DB: db}, time.Hour), false)
	request := func(method, path, body string, c *http.Cookie, status int) *httptest.ResponseRecorder {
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
	login := func(user, center string, status int) *http.Cookie {
		w := request("POST", "/api/session", `{"username":"`+user+`","password":"Arezo-demo-1405","center":"`+center+`"}`, nil, status)
		if status != 204 {
			return nil
		}
		return w.Result().Cookies()[0]
	}
	change := func(active bool) {
		t.Helper()
		_, e := db.Exec("UPDATE memberships SET active=$1 WHERE account_id=(SELECT id FROM accounts WHERE username='roya') AND center='school'", active)
		if e != nil {
			t.Fatal(e)
		}
	}
	change(true)
	defer change(true)
	school := login("roya", "school", 204)
	academy := login("roya", "academy", 204)
	login("sara", "academy", 401)
	if !school.HttpOnly || school.SameSite != http.SameSiteStrictMode {
		t.Fatal("missing session protections")
	}
	const schoolPath = "/api/centers/school/workspace"
	const academyPath = "/api/centers/academy/workspace"
	for _, tc := range []struct {
		path, role string
		cookie     *http.Cookie
	}{{schoolPath, "teacher", school}, {academyPath, "student", academy}} {
		w := request("GET", tc.path, "", tc.cookie, 200)
		if !strings.Contains(w.Body.String(), `"role":"`+tc.role+`"`) {
			t.Fatal(w.Body.String())
		}
	}
	request("GET", schoolPath, "", nil, 401)
	request("GET", academyPath, "", school, 403)
	setRole := func(role string) {
		t.Helper()
		_, e := db.Exec("UPDATE memberships SET role=$1 WHERE account_id=(SELECT id FROM accounts WHERE username='roya') AND center='school'", role)
		if e != nil {
			t.Fatal(e)
		}
	}
	defer setRole("teacher")
	setRole("deputy")
	if w := request("GET", schoolPath, "", school, 200); !strings.Contains(w.Body.String(), `"role":"deputy"`) {
		t.Fatal(w.Body.String())
	}
	change(false)
	request("GET", schoolPath, "", school, 403)
	request("GET", academyPath, "", academy, 200)
	change(true)
	request("GET", schoolPath, "", school, 403)
	request("DELETE", "/api/session", "", academy, 204)
	request("GET", academyPath, "", academy, 403)
}
