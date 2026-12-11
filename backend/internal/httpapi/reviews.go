package httpapi

import (
	"arezo/internal/marking"
	"mime"
	"net/http"
	"strconv"
)

func attachReviewRoutes(handle func(string, func(http.ResponseWriter, *http.Request, []byte) error), s marking.Store) {
	root := "/api/centers/{center}"
	handle("GET "+root+"/reviewing", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		page, _ := strconv.Atoi(r.URL.Query().Get("page"))
		v, e := s.ReviewQueue(r.Context(), h, r.PathValue("center"), page)
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("POST "+root+"/marking/{id}/review/{question}", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		var in marking.Publication
		if !decodeExam(w, r, &in) {
			return marking.Invalid
		}
		v, e := s.RequestReview(r.Context(), h, r.PathValue("center"), r.PathValue("id"), r.PathValue("question"), in)
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("GET "+root+"/reviews/{id}", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		v, e := s.Review(r.Context(), h, r.PathValue("center"), r.PathValue("id"))
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	for _, action := range []string{"assess", "resolve"} {
		handle("POST "+root+"/reviews/{id}/"+action, func(w http.ResponseWriter, r *http.Request, h []byte) error {
			var in marking.Assessment
			if !decodeExam(w, r, &in) {
				return marking.Invalid
			}
			v, e := s.ReviewAssess(r.Context(), h, r.PathValue("center"), r.PathValue("id"), in, action == "resolve")
			if e == nil {
				output(w, 200, v)
			}
			return e
		})
	}
	handle("POST "+root+"/attempts/{id}/appeals", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		var in marking.AppealCommand
		if !decodeExam(w, r, &in) {
			return marking.Invalid
		}
		v, e := s.Appeal(r.Context(), h, r.PathValue("center"), r.PathValue("id"), in)
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("GET "+root+"/appeals/{id}", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		v, e := s.AppealDetail(r.Context(), h, r.PathValue("center"), r.PathValue("id"))
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("POST "+root+"/appeals/{id}/decide", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		var in marking.AppealDecision
		if !decodeExam(w, r, &in) {
			return marking.Invalid
		}
		v, e := s.DecideAppeal(r.Context(), h, r.PathValue("center"), r.PathValue("id"), in)
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	for _, kind := range []string{"review", "appeal"} {
		for _, resource := range []string{"files", "images"} {
			handle("GET "+root+"/"+kind+"s/{id}/"+resource+"/{resource}", func(w http.ResponseWriter, r *http.Request, h []byte) error {
				typ, data, e := s.ReviewResource(r.Context(), h, r.PathValue("center"), kind, r.PathValue("id"), r.PathValue("resource"), resource == "images")
				if e == nil {
					w.Header().Set("Content-Type", typ)
					if resource == "files" {
						ext := map[string]string{"image/png": "png", "image/jpeg": "jpg", "application/pdf": "pdf"}[typ]
						w.Header().Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": "answer." + ext}))
					}
					w.Write(data)
				}
				return e
			})
		}
	}
}
