package httpapi

import (
	"arezo/internal/academy"
	"arezo/internal/access"
	"crypto/sha256"
	"errors"
	"net/http"
)

func AcademyRoutes(base http.Handler, s academy.Store) http.Handler {
	mux := http.NewServeMux()
	mux.Handle("/", base)
	handle := func(pattern string, run func(http.ResponseWriter, *http.Request, []byte) error) {
		mux.HandleFunc(pattern, func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Cache-Control", "private,no-store")
			w.Header().Set("X-Content-Type-Options", "nosniff")
			cookie, e := r.Cookie(cookieName)
			if e != nil {
				problem(w, 401, "ابتدا وارد ماهور شوید.")
				return
			}
			hash := sha256.Sum256([]byte(cookie.Value))
			e = run(w, r, hash[:])
			var rule academy.RuleError
			switch {
			case e == nil:
			case errors.As(e, &rule):
				problem(w, 422, rule.Message)
			case errors.Is(e, access.Denied):
				problem(w, 403, "به این بخش از ماهور دسترسی ندارید.")
			case errors.Is(e, academy.Missing):
				problem(w, 404, e.Error())
			case errors.Is(e, academy.Conflict):
				problem(w, 409, e.Error())
			case errors.Is(e, academy.Invalid):
				problem(w, 422, e.Error())
			default:
				internal(w, e)
			}
		})
	}
	const root = "/api/centers/{center}/academy/courses"
	handle("GET /api/centers/{center}/academy/overview", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		v, e := s.Overview(r.Context(), h, r.PathValue("center"))
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("GET /api/centers/{center}/academy/trainees", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		v, e := s.Trainees(r.Context(), h, r.PathValue("center"))
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("GET /api/centers/{center}/academy/sessions", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		v, e := s.AllSessions(r.Context(), h, r.PathValue("center"))
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("GET /api/centers/{center}/academy/people", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		v, e := s.People(r.Context(), h, r.PathValue("center"), r.URL.Query().Get("role"), r.URL.Query().Get("q"))
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("GET "+root, func(w http.ResponseWriter, r *http.Request, h []byte) error {
		v, e := s.Courses(r.Context(), h, r.PathValue("center"))
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("POST "+root, func(w http.ResponseWriter, r *http.Request, h []byte) error {
		var v academy.CourseInput
		if !decodeRecord(w, r, &v) {
			return academy.Invalid
		}
		out, e := s.Create(r.Context(), h, r.PathValue("center"), v)
		if e == nil {
			output(w, 201, out)
		}
		return e
	})
	handle("GET "+root+"/{course}/enrollments", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		v, e := s.Enrollments(r.Context(), h, r.PathValue("center"), r.PathValue("course"))
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("POST "+root+"/{course}/enrollments", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		var v academy.EnrollmentInput
		if !decodeRecord(w, r, &v) {
			return academy.Invalid
		}
		out, e := s.Enroll(r.Context(), h, r.PathValue("center"), r.PathValue("course"), v)
		if e == nil {
			output(w, 201, out)
		}
		return e
	})
	handle("POST "+root+"/{course}/enrollments/bulk", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		var v academy.BulkEnrollmentInput
		if !decodeRecord(w, r, &v) {
			return academy.Invalid
		}
		out, e := s.EnrollMany(r.Context(), h, r.PathValue("center"), r.PathValue("course"), v)
		if e == nil {
			output(w, 201, out)
		}
		return e
	})
	handle("GET "+root+"/{course}/sessions", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		v, e := s.Sessions(r.Context(), h, r.PathValue("center"), r.PathValue("course"))
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("POST "+root+"/{course}/sessions", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		var v academy.SessionInput
		if !decodeRecord(w, r, &v) {
			return academy.Invalid
		}
		out, e := s.CreateSession(r.Context(), h, r.PathValue("center"), r.PathValue("course"), v)
		if e == nil {
			output(w, 201, out)
		}
		return e
	})
	handle("PATCH "+root+"/{course}", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		var v academy.CourseEdit
		if !decodeRecord(w, r, &v) {
			return academy.Invalid
		}
		out, e := s.UpdateCourse(r.Context(), h, r.PathValue("center"), r.PathValue("course"), v)
		if e == nil {
			output(w, 200, out)
		}
		return e
	})
	handle("POST "+root+"/{course}/archive", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		var v struct {
			Archived bool `json:"archived"`
		}
		if !decodeRecord(w, r, &v) {
			return academy.Invalid
		}
		out, e := s.ArchiveCourse(r.Context(), h, r.PathValue("center"), r.PathValue("course"), v.Archived)
		if e == nil {
			output(w, 200, out)
		}
		return e
	})
	handle("POST "+root+"/{course}/tuition-quote", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		var v academy.TuitionTerms
		if !decodeRecord(w, r, &v) {
			return academy.Invalid
		}
		out, e := s.Quote(r.Context(), h, r.PathValue("center"), r.PathValue("course"), v)
		if e == nil {
			output(w, 200, out)
		}
		return e
	})
	handle("POST "+root+"/{course}/sessions/recurring", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		var v academy.RecurringInput
		if !decodeRecord(w, r, &v) {
			return academy.Invalid
		}
		out, e := s.CreateRecurringSessions(r.Context(), h, r.PathValue("center"), r.PathValue("course"), v)
		if e == nil {
			output(w, 201, out)
		}
		return e
	})
	handle("POST "+root+"/{course}/sessions/{session}/cancel", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		var v academy.CancelInput
		if !decodeRecord(w, r, &v) {
			return academy.Invalid
		}
		out, e := s.CancelSession(r.Context(), h, r.PathValue("center"), r.PathValue("course"), r.PathValue("session"), v)
		if e == nil {
			output(w, 200, out)
		}
		return e
	})
	return mux
}
