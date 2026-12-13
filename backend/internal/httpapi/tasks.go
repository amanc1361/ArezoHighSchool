package httpapi

import (
	"arezo/internal/access"
	"arezo/internal/tasks"
	"crypto/sha256"
	"errors"
	"mime"
	"net/http"
	"strconv"
)

func TaskRoutes(base http.Handler, s tasks.Store) http.Handler {
	mux := http.NewServeMux()
	mux.Handle("/", base)
	const root = "/api/centers/{center}/tasks"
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
				problem(w, 403, "به این کار دسترسی ندارید.")
			case errors.Is(err, tasks.Conflict):
				problem(w, 409, err.Error())
			case errors.Is(err, tasks.Invalid), errors.Is(err, tasks.Cycle), errors.Is(err, tasks.Blocked):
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
		var change tasks.Change
		if !decodeRecordLimit(w, r, &change, 3<<20) {
			return tasks.Invalid
		}
		id, err := s.Save(r.Context(), h, c, change)
		if err == nil {
			output(w, 200, map[string]string{"id": id})
		}
		return err
	})
	handle("GET "+root+"/{task}/files/{revision}", func(w http.ResponseWriter, r *http.Request, h []byte, c string) error {
		revision, err := strconv.Atoi(r.PathValue("revision"))
		if err != nil {
			return tasks.Invalid
		}
		name, data, err := s.File(r.Context(), h, c, r.PathValue("task"), revision)
		if err != nil {
			return err
		}
		w.Header().Set("Content-Type", "application/octet-stream")
		w.Header().Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": name}))
		_, _ = w.Write(data)
		return nil
	})
	return mux
}
