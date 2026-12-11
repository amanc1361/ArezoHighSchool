package httpapi

import (
	"arezo/internal/marking"
	"net/http"
	"strconv"
)

func attachAnalysisRoutes(handle func(string, func(http.ResponseWriter, *http.Request, []byte) error), s marking.Store) {
	root := "/api/centers/{center}/exam-analysis"
	handle("GET "+root+"/{exam}/ranking", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		page, _ := strconv.Atoi(r.URL.Query().Get("page"))
		version := -1
		if raw := r.URL.Query().Get("keyVersion"); raw != "" {
			n, e := strconv.Atoi(raw)
			if e != nil || n < 0 {
				return marking.Invalid
			}
			version = n
		}
		v, e := s.Ranking(r.Context(), h, r.PathValue("center"), r.PathValue("exam"), version, page)
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("GET "+root, func(w http.ResponseWriter, r *http.Request, h []byte) error {
		page, _ := strconv.Atoi(r.URL.Query().Get("page"))
		v, e := s.AnalysisCatalog(r.Context(), h, r.PathValue("center"), page)
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("GET "+root+"/{exam}/groups", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		page, _ := strconv.Atoi(r.URL.Query().Get("page"))
		version := -1
		if raw := r.URL.Query().Get("keyVersion"); raw != "" {
			n, e := strconv.Atoi(raw)
			if e != nil || n < 0 {
				return marking.Invalid
			}
			version = n
		}
		v, e := s.GroupComparison(r.Context(), h, r.PathValue("center"), r.PathValue("exam"), version, page)
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("GET "+root+"/{exam}", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		page, _ := strconv.Atoi(r.URL.Query().Get("page"))
		version := -1
		if raw := r.URL.Query().Get("keyVersion"); raw != "" {
			n, e := strconv.Atoi(raw)
			if e != nil || n < 0 {
				return marking.Invalid
			}
			version = n
		}
		v, e := s.Analysis(r.Context(), h, r.PathValue("center"), r.PathValue("exam"), version, page)
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
}
