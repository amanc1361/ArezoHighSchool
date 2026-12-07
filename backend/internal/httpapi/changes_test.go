package httpapi

import (
	"arezo/internal/weekly"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestChangeRoutesAuthentication(t *testing.T) {
	h := ChangeRoutes(http.NotFoundHandler(), weekly.ChangeService{})
	for _, tc := range []struct{ method, path string }{{"GET", "/session-changes/x"}, {"POST", "/session-changes/x"}, {"POST", "/session-changes/x/check"}, {"GET", "/session-changes/x/spaces"}} {
		w := httptest.NewRecorder()
		h.ServeHTTP(w, httptest.NewRequest(tc.method, "/api/centers/school"+tc.path, nil))
		if w.Code != 401 {
			t.Fatal(tc, w.Code)
		}
	}
}
