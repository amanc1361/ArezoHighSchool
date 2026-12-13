package httpapi

import (
	"arezo/internal/access"
	"arezo/internal/tuition"
	"crypto/sha256"
	"errors"
	"net/http"
)

func TuitionRoutes(base http.Handler, s tuition.Store) http.Handler {
	mux := http.NewServeMux()
	mux.Handle("/", base)
	const root = "/api/centers/{center}/tuition"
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
				problem(w, 403, "به این عملیات مالی دسترسی ندارید.")
			case errors.Is(err, tuition.Conflict):
				problem(w, 409, err.Error())
			case errors.Is(err, tuition.Invalid), errors.Is(err, tuition.Excess):
				problem(w, 422, err.Error())
			default:
				internal(w, err)
			}
		})
	}
	handle("GET "+root, func(w http.ResponseWriter, r *http.Request, h []byte, c string) error {
		result, err := s.Read(r.Context(), h, c, r.URL.Query().Get("enrollment"))
		if err == nil {
			output(w, 200, result)
		}
		return err
	})
	handle("POST "+root, func(w http.ResponseWriter, r *http.Request, h []byte, c string) error {
		var change tuition.Command
		if !decodeRecord(w, r, &change) {
			return tuition.Invalid
		}
		id, err := s.Save(r.Context(), h, c, change)
		if err == nil {
			output(w, 200, map[string]string{"number": id})
		}
		return err
	})
	return mux
}
