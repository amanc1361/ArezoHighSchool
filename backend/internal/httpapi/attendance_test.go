package httpapi

import (
	"arezo/internal/attendance"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestAttendanceRoutesAuthentication(t *testing.T) {
	h := AttendanceRoutes(http.NotFoundHandler(), attendance.Service{})
	for _, path := range []string{"/attendance", "/attendance/context", "/attendance/00000000-0000-0000-0000-000000000001"} {
		for _, method := range []string{"GET", "POST"} {
			if method == "POST" && path != "/attendance/00000000-0000-0000-0000-000000000001" {
				continue
			}
			w := httptest.NewRecorder()
			h.ServeHTTP(w, httptest.NewRequest(method, "/api/centers/school"+path, nil))
			if w.Code != 401 {
				t.Fatal(path, method, w.Code)
			}
		}
	}
}
