package httpapi

import (
	"arezo/internal/access"
	"arezo/internal/classroom"
	"crypto/sha256"
	"errors"
	"io"
	"mime"
	"net/http"
	"net/url"
	"strconv"
)

func ClassroomRoutes(base http.Handler, s classroom.Service) http.Handler {
	mux := http.NewServeMux()
	mux.Handle("/", base)
	handle := func(pattern string, run func(http.ResponseWriter, *http.Request, []byte) error) {
		mux.HandleFunc(pattern, func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Cache-Control", "private,no-store")
			w.Header().Set("X-Content-Type-Options", "nosniff")
			cookie, e := r.Cookie(cookieName)
			if e != nil {
				problem(w, 401, "ابتدا وارد مرکز شوید.")
				return
			}
			h := sha256.Sum256([]byte(cookie.Value))
			e = run(w, r, h[:])
			var rule classroom.RuleError
			switch {
			case e == nil:
			case errors.Is(e, access.Denied):
				problem(w, 403, "اختیار دسترسی به این درس یا فعالیت را ندارید.")
			case errors.Is(e, classroom.Missing):
				problem(w, 404, "فعالیت یا سابقه در این مرکز پیدا نشد.")
			case errors.Is(e, classroom.Invalid):
				problem(w, 422, "عنوان، زمان، پودمان، نمره و قالب فایل را بررسی کنید.")
			case errors.Is(e, classroom.Conflict):
				problem(w, 409, "نسخه تغییر کرده است؛ بازخوانی کنید. تغییرات شما هنوز ثبت نشده‌اند.")
			case errors.As(e, &rule):
				problem(w, 422, rule.Message)
			default:
				internal(w, e)
			}
		})
	}
	number := func(r *http.Request, k string) int { n, _ := strconv.Atoi(r.URL.Query().Get(k)); return n }
	account := func(r *http.Request) int64 {
		n, e := strconv.ParseInt(r.URL.Query().Get("account"), 10, 64)
		if e != nil && r.URL.Query().Get("account") != "" {
			return -1
		}
		return n
	}
	root := "/api/centers/{center}/classroom"
	handle("GET "+root, func(w http.ResponseWriter, r *http.Request, h []byte) error {
		v, e := s.Courses(r.Context(), h, r.PathValue("center"), r.URL.Query().Get("q"), number(r, "page"))
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("GET "+root+"/courses/{course}", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		v, e := s.Course(r.Context(), h, r.PathValue("center"), r.PathValue("course"))
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("GET "+root+"/courses/{course}/activities", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		v, e := s.Activities(r.Context(), h, r.PathValue("center"), r.PathValue("course"), r.URL.Query().Get("q"), r.URL.Query().Get("state"), number(r, "page"))
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("POST "+root+"/courses/{course}/activities", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		var cmd classroom.Command
		if !decodeRecord(w, r, &cmd) {
			return classroom.Invalid
		}
		v, e := s.Save(r.Context(), h, r.PathValue("center"), r.PathValue("course"), "", cmd)
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("POST "+root+"/courses/{course}/activities/{id}", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		var cmd classroom.Command
		if !decodeRecord(w, r, &cmd) {
			return classroom.Invalid
		}
		v, e := s.Save(r.Context(), h, r.PathValue("center"), r.PathValue("course"), r.PathValue("id"), cmd)
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("GET "+root+"/courses/{course}/sessions", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		v, e := s.Sessions(r.Context(), h, r.PathValue("center"), r.PathValue("course"), number(r, "page"))
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("GET "+root+"/courses/{course}/grades", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		v, e := s.Board(r.Context(), h, r.PathValue("center"), r.PathValue("course"), number(r, "module"), r.URL.Query().Get("q"), number(r, "page"))
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("POST "+root+"/courses/{course}/grades/batch", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		var cmd classroom.BatchReviewCommand
		if !decodeRecordLimit(w, r, &cmd, 10<<20) {
			return classroom.Invalid
		}
		v, e := s.BatchReview(r.Context(), h, r.PathValue("center"), r.PathValue("course"), cmd)
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("GET "+root+"/activities/{id}", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		v, e := s.Detail(r.Context(), h, r.PathValue("center"), r.PathValue("id"), r.URL.Query().Get("q"), number(r, "page"), number(r, "eventsPage"))
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("GET "+root+"/activities/{id}/work", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		v, e := s.Work(r.Context(), h, r.PathValue("center"), r.PathValue("id"), account(r), number(r, "page"), number(r, "reviewsPage"))
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("POST "+root+"/activities/{id}/submit", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		var cmd classroom.SubmitCommand
		if !decodeRecord(w, r, &cmd) {
			return classroom.Invalid
		}
		v, e := s.Submit(r.Context(), h, r.PathValue("center"), r.PathValue("id"), cmd)
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("POST "+root+"/activities/{id}/review", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		var cmd classroom.ReviewCommand
		if !decodeRecord(w, r, &cmd) {
			return classroom.Invalid
		}
		v, e := s.Review(r.Context(), h, r.PathValue("center"), r.PathValue("id"), account(r), cmd)
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("POST "+root+"/activities/{id}/files", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		name, e := url.QueryUnescape(r.Header.Get("X-Filename"))
		if e != nil {
			return classroom.Invalid
		}
		data, e := io.ReadAll(http.MaxBytesReader(w, r.Body, (10<<20)+1))
		if e != nil || len(data) > 10<<20 {
			return classroom.Invalid
		}
		v, e := s.Upload(r.Context(), h, r.PathValue("center"), r.PathValue("id"), name, data)
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("GET "+root+"/files/{id}", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		v, data, e := s.Download(r.Context(), h, r.PathValue("center"), r.PathValue("id"))
		if e != nil {
			return e
		}
		w.Header().Set("Content-Type", v.Mime)
		w.Header().Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": v.Name}))
		w.Header().Set("Content-Security-Policy", "default-src 'none'; sandbox")
		w.Header().Set("Content-Length", strconv.Itoa(len(data)))
		w.WriteHeader(200)
		_, e = w.Write(data)
		return e
	})
	return mux
}
