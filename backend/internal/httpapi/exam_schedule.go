package httpapi

import (
	"arezo/internal/access"
	"arezo/internal/examschedule"
	"crypto/sha256"
	"errors"
	"net/http"
)

// ExamScheduleRoutes serves the exam timetable CRUD under
// /api/centers/{center}/exam-schedules.
func ExamScheduleRoutes(base http.Handler, s examschedule.Store) http.Handler {
	mux := http.NewServeMux()
	mux.Handle("/", base)
	const root = "/api/centers/{center}/exam-schedules"
	handle := func(pattern string, run func(http.ResponseWriter, *http.Request, []byte, string) error) {
		mux.HandleFunc(pattern, func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Cache-Control", "private, no-store")
			w.Header().Set("X-Content-Type-Options", "nosniff")
			cookie, err := r.Cookie(cookieName)
			if err != nil {
				problem(w, 401, "ابتدا وارد مرکز شوید.")
				return
			}
			hash := sha256.Sum256([]byte(cookie.Value))
			err = run(w, r, hash[:], r.PathValue("center"))
			switch {
			case err == nil:
			case errors.Is(err, access.Denied):
				problem(w, 403, "به برنامهٔ امتحانات این مرکز دسترسی ندارید.")
			case errors.Is(err, examschedule.NotFound):
				problem(w, 404, err.Error())
			case errors.Is(err, examschedule.Invalid):
				problem(w, 422, err.Error())
			default:
				internal(w, err)
			}
		})
	}
	handle("GET "+root, func(w http.ResponseWriter, r *http.Request, h []byte, c string) error {
		result, err := s.List(r.Context(), h, c)
		if err == nil {
			output(w, 200, result)
		}
		return err
	})
	handle("POST "+root, func(w http.ResponseWriter, r *http.Request, h []byte, c string) error {
		var input examschedule.Input
		if !decodeRecord(w, r, &input) {
			return examschedule.Invalid
		}
		id, err := s.Create(r.Context(), h, c, input)
		if err == nil {
			output(w, 201, map[string]string{"id": id})
		}
		return err
	})
	handle("PUT "+root+"/{id}", func(w http.ResponseWriter, r *http.Request, h []byte, c string) error {
		var input examschedule.Input
		if !decodeRecord(w, r, &input) {
			return examschedule.Invalid
		}
		if err := s.Update(r.Context(), h, c, r.PathValue("id"), input); err != nil {
			return err
		}
		w.WriteHeader(204)
		return nil
	})
	handle("DELETE "+root+"/{id}", func(w http.ResponseWriter, r *http.Request, h []byte, c string) error {
		if err := s.Delete(r.Context(), h, c, r.PathValue("id")); err != nil {
			return err
		}
		w.WriteHeader(204)
		return nil
	})
	return mux
}
