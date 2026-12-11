package httpapi

import (
	"arezo/internal/marking"
	"net/http"
	"strconv"
)

func attachRegradeRoutes(handle func(string, func(http.ResponseWriter, *http.Request, []byte) error), s marking.Store) {
	root := "/api/centers/{center}/regrading"
	handle("GET "+root+"/{exam}/images/{image}", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		typ, data, e := s.RegradeImage(r.Context(), h, r.PathValue("center"), r.PathValue("exam"), r.PathValue("image"))
		if e == nil {
			w.Header().Set("Content-Type", typ)
			_, e = w.Write(data)
		}
		return e
	})
	handle("GET "+root, func(w http.ResponseWriter, r *http.Request, h []byte) error {
		page, _ := strconv.Atoi(r.URL.Query().Get("page"))
		v, e := s.RegradeCatalog(r.Context(), h, r.PathValue("center"), page)
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("GET "+root+"/{exam}", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		v, e := s.RegradeExam(r.Context(), h, r.PathValue("center"), r.PathValue("exam"))
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("POST "+root+"/{exam}/preview", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		var in marking.RegradeRequest
		if !decodeExam(w, r, &in) {
			return marking.Invalid
		}
		v, e := s.RegradePreview(r.Context(), h, r.PathValue("center"), r.PathValue("exam"), in)
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("GET "+root+"/batches/{id}", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		v, e := s.RegradeBatch(r.Context(), h, r.PathValue("center"), r.PathValue("id"))
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("POST "+root+"/batches/{id}/apply", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		var in struct {
			Confirmed bool `json:"confirmed"`
		}
		if !decodeExam(w, r, &in) {
			return marking.Invalid
		}
		v, e := s.RegradeApply(r.Context(), h, r.PathValue("center"), r.PathValue("id"), in.Confirmed)
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
}
