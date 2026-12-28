package httpapi

import (
	"arezo/internal/access"
	"arezo/internal/sharedfiles"
	"crypto/sha256"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
)

// SharedFileRoutes serves educational files under
// /api/centers/{center}/shared-files.
func SharedFileRoutes(base http.Handler, s sharedfiles.Store) http.Handler {
	mux := http.NewServeMux()
	mux.Handle("/", base)
	const root = "/api/centers/{center}/shared-files"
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
				problem(w, 403, "به فایل‌های آموزشی این مرکز دسترسی ندارید.")
			case errors.Is(err, sharedfiles.NotFound):
				problem(w, 404, err.Error())
			case errors.Is(err, sharedfiles.Invalid):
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
		r.Body = http.MaxBytesReader(w, r.Body, sharedfiles.MaxSize+(1<<20))
		if err := r.ParseMultipartForm(1 << 20); err != nil {
			return sharedfiles.Invalid
		}
		defer r.MultipartForm.RemoveAll()
		file, header, err := r.FormFile("file")
		if err != nil {
			return sharedfiles.Invalid
		}
		defer file.Close()
		data, err := io.ReadAll(io.LimitReader(file, sharedfiles.MaxSize+1))
		if err != nil {
			return err
		}
		var classIDs []string
		for _, value := range r.Form["classIds"] {
			classIDs = append(classIDs, strings.Split(value, ",")...)
		}
		id, err := s.Create(r.Context(), h, c, sharedfiles.Meta{
			Title: r.FormValue("title"), Description: r.FormValue("description"), ClassIDs: classIDs,
		}, header.Filename, data)
		if err == nil {
			output(w, 201, map[string]string{"id": id})
		}
		return err
	})
	handle("PUT "+root+"/{id}", func(w http.ResponseWriter, r *http.Request, h []byte, c string) error {
		var meta sharedfiles.Meta
		if !decodeRecord(w, r, &meta) {
			return sharedfiles.Invalid
		}
		if err := s.Update(r.Context(), h, c, r.PathValue("id"), meta); err != nil {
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
	serve := func(inline bool) func(http.ResponseWriter, *http.Request, []byte, string) error {
		return func(w http.ResponseWriter, r *http.Request, h []byte, c string) error {
			f, err := s.Download(r.Context(), h, c, r.PathValue("id"))
			if err != nil {
				return err
			}
			disposition := "attachment"
			if inline && (f.Mime == "application/pdf" || strings.HasPrefix(f.Mime, "image/")) {
				disposition = "inline"
			}
			w.Header().Set("Content-Type", f.Mime)
			w.Header().Set("Content-Disposition", disposition+"; filename*=UTF-8''"+strings.ReplaceAll(url.QueryEscape(f.Name), "+", "%20"))
			w.Header().Set("Content-Length", fmt.Sprint(len(f.Data)))
			_, err = w.Write(f.Data)
			return err
		}
	}
	handle("GET "+root+"/{id}/download", serve(false))
	handle("GET "+root+"/{id}/preview", serve(true))
	return mux
}
