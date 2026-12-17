package httpapi

import (
	"arezo/internal/classroom"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestClassroomRoutesAuthentication(t *testing.T) {
	h := ClassroomRoutes(http.NotFoundHandler(), classroom.Service{})
	for _, path := range []string{"", "/courses/x", "/courses/x/activities", "/courses/x/activities/y", "/courses/x/sessions", "/courses/x/grades", "/courses/x/grades/batch", "/activities/x", "/activities/x/work", "/activities/x/submit", "/activities/x/review", "/activities/x/files", "/files/x"} {
		method := "GET"
		if path == "/courses/x/activities/y" || path == "/courses/x/grades/batch" || path == "/activities/x/submit" || path == "/activities/x/review" || path == "/activities/x/files" {
			method = "POST"
		}
		w := httptest.NewRecorder()
		h.ServeHTTP(w, httptest.NewRequest(method, "/api/centers/school/classroom"+path, nil))
		if w.Code != 401 {
			t.Fatal(path, w.Code)
		}
	}
}
