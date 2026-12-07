package httpapi

import (
	"arezo/internal/weekly"
	"net/http"
	"net/http/httptest"
	"testing"
)

// Registration is part of startup: crossing wildcard patterns must not panic.
func TestWeeklyRoutesRegisterAndRequireAuthentication(t *testing.T) {
	handler := WeeklyRoutes(http.NotFoundHandler(), weekly.Service{})
	for _, path := range []string{"", "/years", "/options", "/pattern?patternId=00000000-0000-0000-0000-000000000001", "/00000000-0000-0000-0000-000000000001", "/00000000-0000-0000-0000-000000000001/history"} {
		t.Run(path, func(t *testing.T) {
			r := httptest.NewRequest("GET", "/api/centers/school/weekly-plans"+path, nil)
			w := httptest.NewRecorder()
			handler.ServeHTTP(w, r)
			if w.Code != http.StatusUnauthorized {
				t.Fatal(w.Code, w.Body.String())
			}
		})
	}
}
