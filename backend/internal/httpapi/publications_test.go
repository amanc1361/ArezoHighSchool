package httpapi

import (
	"arezo/internal/weekly"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestPublicationRoutesStartupAndAuthentication(t *testing.T) {
	handler := WeeklyRoutes(PublicationRoutes(http.NotFoundHandler(), weekly.PublicationService{}), weekly.Service{})
	for _, tc := range []struct{ method, path string }{{"GET", "/calendar-publications?planId=x"}, {"POST", "/calendar-publications"}, {"GET", "/calendar-publications/x"}, {"GET", "/calendar-publications/x/print"}, {"POST", "/calendar-publications/x/withdraw"}, {"POST", "/weekly-plans/x/prepare-publication"}, {"GET", "/calendar-agenda"}, {"GET", "/calendar-agenda/context"}} {
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, httptest.NewRequest(tc.method, "/api/centers/school"+tc.path, nil))
		if w.Code != 401 {
			t.Fatal(tc, w.Code, w.Body.String())
		}
	}
}
