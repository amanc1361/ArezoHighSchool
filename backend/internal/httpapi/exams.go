package httpapi

import (
	"arezo/internal/access"
	"arezo/internal/exams"
	"arezo/internal/exams/assembly"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"io"
	"mime"
	"net/http"
	"strconv"
)

func ExamRoutes(base http.Handler, s exams.Service) http.Handler {
	mux := http.NewServeMux()
	mux.Handle("/", base)
	root := "/api/centers/{center}/exams"
	handle := func(route string, run func(http.ResponseWriter, *http.Request, []byte) error) {
		mux.HandleFunc(route, func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Cache-Control", "private,no-store")
			w.Header().Set("X-Content-Type-Options", "nosniff")
			cookie, e := r.Cookie(cookieName)
			if e != nil {
				problem(w, 401, "ابتدا وارد مرکز شوید.")
				return
			}
			hash := sha256.Sum256([]byte(cookie.Value))
			e = run(w, r, hash[:])
			switch {
			case e == nil:
				return
			case errors.Is(e, access.Denied):
				problem(w, 403, "اختیار این عملیات آزمون را در مرکز انتخابی ندارید.")
			case errors.Is(e, exams.Missing):
				problem(w, 404, "آزمون پیدا نشد.")
			case errors.Is(e, exams.Unmapped):
				problem(w, 422, "ابتدا سؤال‌های قدیمی را در بانک به درس و مبحث تعریف‌شده متصل و نسخهٔ جدید را انتخاب کنید.")
			case errors.Is(e, exams.Invalid):
				problem(w, 422, "سؤال‌ها، مخاطبان فعال و بازهٔ زمانی آزمون را بررسی کنید.")
			case errors.Is(e, exams.Conflict):
				problem(w, 409, "نسخهٔ آزمون تغییر کرده یا قبلاً منتشر شده است. بازخوانی کنید.")
			default:
				internal(w, e)
			}
		})
	}
	handle("POST "+root+"/assemble", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		var in assembly.Request
		if !decodeExam(w, r, &in) {
			return exams.Invalid
		}
		out, e := s.Assemble(r.Context(), h, r.PathValue("center"), in)
		if e == nil {
			output(w, 200, out)
		}
		return e
	})
	handle("POST "+root+"/{id}/copy", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		var in struct {
			RequestID string `json:"requestId"`
			Revision  int    `json:"revision"`
		}
		if !decodeExam(w, r, &in) {
			return exams.Invalid
		}
		out, e := s.Copy(r.Context(), h, r.PathValue("center"), r.PathValue("id"), in.RequestID, in.Revision)
		if e == nil {
			output(w, 200, out)
		}
		return e
	})
	handle("GET "+root+"/{id}/images/{image}", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		typ, data, e := s.Image(r.Context(), h, r.PathValue("center"), r.PathValue("id"), r.PathValue("image"))
		if e == nil {
			w.Header().Set("Content-Type", typ)
			w.Write(data)
		}
		return e
	})
	handle("GET "+root, func(w http.ResponseWriter, r *http.Request, h []byte) error {
		page, _ := strconv.Atoi(r.URL.Query().Get("page"))
		p, e := s.List(r.Context(), h, r.PathValue("center"), r.URL.Query().Get("q"), page)
		if e == nil {
			output(w, 200, p)
		}
		return e
	})
	handle("GET "+root+"/audience-sources", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		q := r.URL.Query()
		page, _ := strconv.Atoi(q.Get("page"))
		v, e := s.AudienceSources(r.Context(), h, r.PathValue("center"), exams.AudienceQuery{Kind: q.Get("kind"), Year: q.Get("year"), Search: q.Get("q"), Selected: q.Get("selected"), Page: page})
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("POST "+root+"/audience-preview", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		var p exams.Content
		if !decodeExam(w, r, &p) {
			return exams.Invalid
		}
		page, _ := strconv.Atoi(r.URL.Query().Get("page"))
		v, e := s.AudiencePreview(r.Context(), h, r.PathValue("center"), p, exams.AudienceQuery{Page: page, Search: r.URL.Query().Get("q")})
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("GET "+root+"/{id}/audience", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		page, _ := strconv.Atoi(r.URL.Query().Get("page"))
		v, e := s.ReadAudience(r.Context(), h, r.PathValue("center"), r.PathValue("id"), exams.AudienceQuery{Page: page, Search: r.URL.Query().Get("q")})
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("GET "+root+"/audience", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		p, e := s.AudienceOptions(r.Context(), h, r.PathValue("center"), r.URL.Query().Get("q"))
		if e == nil {
			output(w, 200, p)
		}
		return e
	})
	handle("GET "+root+"/{id}", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		p, e := s.Read(r.Context(), h, r.PathValue("center"), r.PathValue("id"))
		if e == nil {
			output(w, 200, p)
		}
		return e
	})
	save := func(w http.ResponseWriter, r *http.Request, h []byte) error {
		var c exams.Command
		if !decodeExam(w, r, &c) {
			return exams.Invalid
		}
		p, e := s.Save(r.Context(), h, r.PathValue("center"), r.PathValue("id"), c)
		if e == nil {
			output(w, 200, p)
		}
		return e
	}
	handle("POST "+root, save)
	handle("PUT "+root+"/{id}", save)
	handle("POST "+root+"/{id}/publish", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		var c struct {
			Revision int `json:"revision"`
		}
		if !decodeExam(w, r, &c) {
			return exams.Invalid
		}
		p, e := s.Publish(r.Context(), h, r.PathValue("center"), r.PathValue("id"), c.Revision)
		if e == nil {
			output(w, 200, p)
		}
		return e
	})
	return mux
}
func decodeExam(w http.ResponseWriter, r *http.Request, v any) bool {
	typ, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if typ != "application/json" {
		return false
	}
	d := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20))
	d.DisallowUnknownFields()
	return d.Decode(v) == nil && d.Decode(&struct{}{}) == io.EOF
}
