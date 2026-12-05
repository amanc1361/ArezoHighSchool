package httpapi_test

import (
	"arezo/internal/httpapi"
	"arezo/internal/identity"
	"arezo/internal/postgres"
	"arezo/migrations"
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"testing"
	"time"
)

func TestCandidatePolicy(t *testing.T) {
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
	call := func(method, path string, c *http.Cookie, body any, status int) *httptest.ResponseRecorder {
		t.Helper()
		b, err := json.Marshal(body)
		if err != nil {
			t.Fatal(err)
		}
		r := httptest.NewRequest(method, path, bytes.NewReader(b))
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
	login := func(user, center string) *http.Cookie {
		return call("POST", "/api/session", nil, map[string]string{"username": user, "center": center, "password": "Arezo-demo-1405"}, 204).Result().Cookies()[0]
	}
	admin := login("academy-manager", "academy")
	student := login("roya", "academy")
	school := login("manager", "school")
	const path = "/api/centers/academy/group-policy"
	get := func() identity.Policy {
		var p identity.Policy
		if err := json.Unmarshal(call("GET", path, admin, nil, 200).Body.Bytes(), &p); err != nil {
			t.Fatal(err)
		}
		return p
	}
	original := get()
	defer func() { original.Revision = get().Revision; call("PUT", path, admin, original, 204) }()
	p := identity.Policy{Revision: original.Revision, Enabled: []string{"exam.participate"}, Groups: []identity.Group{{ID: "72ae0123-8755-43ef-b2cc-ab185b1c105a", Title: "گروه طراحی", Members: []string{"roya"}, Features: []string{"exam.participate"}}}, Individuals: []identity.IndividualRule{}}
	call("GET", path, student, nil, 403)
	call("PUT", path, student, p, 403)
	call("PUT", path, school, p, 403)
	call("GET", "/api/centers/school/group-policy", school, nil, 403)
	call("PUT", path, admin, p, 204)
	call("PUT", path, admin, p, 409)
	check := func(reason string) {
		t.Helper()
		var w identity.Workspace
		if err := json.Unmarshal(call("GET", "/api/centers/academy/workspace", student, nil, 200).Body.Bytes(), &w); err != nil {
			t.Fatal(err)
		}
		for _, f := range w.Features {
			if f.Code == "exam.participate" && f.Reason == reason {
				return
			}
		}
		t.Fatalf("expected %s, got %+v", reason, w.Features)
	}
	check("group")
	p.Revision = get().Revision
	p.Groups[0].Members = []string{"sara"}
	call("PUT", path, admin, p, 422)
	check("group")
	p = get()
	p.Individuals = []identity.IndividualRule{{Username: "roya", Feature: "exam.participate", Allowed: false}}
	call("PUT", path, admin, p, 204)
	check("individual-deny")
	p = get()
	p.Individuals[0].Allowed = true
	call("PUT", path, admin, p, 204)
	check("individual-allow")
	p = get()
	p.Enabled = []string{}
	call("PUT", path, admin, p, 204)
	check("disabled")
	var actor string
	if err = db.QueryRow("SELECT actor FROM policy_changes WHERE center='academy' ORDER BY revision DESC LIMIT 1").Scan(&actor); err != nil || actor != "academy-manager" {
		t.Fatalf("audit: %s %v", actor, err)
	}
}
