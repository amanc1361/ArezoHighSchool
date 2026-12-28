package httpapi

import (
	"arezo/internal/access"
	"arezo/internal/onlineclass"
	"crypto/sha256"
	"errors"
	"fmt"
	"net/http"
	"os"
	"strings"
)

// OnlineClassRoutes serves /api/centers/{center}/online-class (LiveKit).
// Hidden until the main admin enables it.
func OnlineClassRoutes(base http.Handler, s onlineclass.Store) http.Handler {
	mux := http.NewServeMux()
	mux.Handle("/", base)
	const root = "/api/centers/{center}/online-class"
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
			case errors.Is(err, onlineclass.Disabled):
				problem(w, 404, "چنین بخشی وجود ندارد.")
			case errors.Is(err, access.Denied):
				problem(w, 403, "به کلاس آنلاین دسترسی ندارید.")
			case errors.Is(err, onlineclass.NotFound):
				problem(w, 404, "جلسه پیدا نشد.")
			case errors.Is(err, onlineclass.RecordingFailed):
				problem(w, 502, "سرویس ضبط در دسترس نیست. از روشن بودن سرویس ضبط (egress) روی سرور مطمئن شوید.")
			case errors.Is(err, onlineclass.Invalid):
				problem(w, 422, "کلاس آنلاین هنوز آماده نیست یا زمان جلسه نرسیده است.")
			default:
				internal(w, err)
			}
		})
	}
	handle("GET "+root, func(w http.ResponseWriter, r *http.Request, h []byte, c string) error {
		out, err := s.Overview(r.Context(), h, c)
		if err == nil {
			output(w, 200, out)
		}
		return err
	})
	handle("PUT "+root+"/settings", func(w http.ResponseWriter, r *http.Request, h []byte, c string) error {
		var in onlineclass.SaveSettings
		if !decodeRecord(w, r, &in) {
			return onlineclass.Invalid
		}
		st, err := s.Save(r.Context(), h, c, in)
		if err == nil {
			output(w, 200, st)
		}
		return err
	})
	handle("POST "+root+"/join", func(w http.ResponseWriter, r *http.Request, h []byte, c string) error {
		var in struct {
			SessionID string `json:"sessionId"`
		}
		if !decodeRecord(w, r, &in) || in.SessionID == "" {
			return onlineclass.Invalid
		}
		out, err := s.Join(r.Context(), h, c, in.SessionID)
		if err == nil {
			output(w, 200, out)
		}
		return err
	})
	handle("POST "+root+"/leave", func(w http.ResponseWriter, r *http.Request, h []byte, c string) error {
		var in struct {
			Room string `json:"room"`
		}
		if !decodeRecord(w, r, &in) {
			return onlineclass.Invalid
		}
		if err := s.Leave(r.Context(), h, c, in.Room); err != nil {
			return err
		}
		w.WriteHeader(204)
		return nil
	})

	handle("POST "+root+"/recording/start", func(w http.ResponseWriter, r *http.Request, h []byte, c string) error {
		var in struct {
			SessionID string `json:"sessionId"`
		}
		if !decodeRecord(w, r, &in) || in.SessionID == "" {
			return onlineclass.Invalid
		}
		out, err := s.StartRecording(r.Context(), h, c, in.SessionID)
		if err == nil {
			output(w, 200, out)
		}
		return err
	})
	handle("POST "+root+"/recording/stop", func(w http.ResponseWriter, r *http.Request, h []byte, c string) error {
		var in struct {
			SessionID string `json:"sessionId"`
		}
		if !decodeRecord(w, r, &in) || in.SessionID == "" {
			return onlineclass.Invalid
		}
		out, err := s.StopRecording(r.Context(), h, c, in.SessionID)
		if err == nil {
			output(w, 200, out)
		}
		return err
	})
	handle("GET "+root+"/recording", func(w http.ResponseWriter, r *http.Request, h []byte, c string) error {
		out, err := s.RecordingStatus(r.Context(), h, c, r.URL.Query().Get("sessionId"))
		if err == nil {
			output(w, 200, out)
		}
		return err
	})
	handle("GET "+root+"/recordings", func(w http.ResponseWriter, r *http.Request, h []byte, c string) error {
		out, err := s.Recordings(r.Context(), h, c)
		if err == nil {
			output(w, 200, map[string]any{"recordings": out})
		}
		return err
	})
	handle("GET "+root+"/recordings/{id}/download", func(w http.ResponseWriter, r *http.Request, h []byte, c string) error {
		rec, path, err := s.RecordingFile(r.Context(), h, c, r.PathValue("id"))
		if err != nil {
			return err
		}
		f, err := os.Open(path)
		if err != nil {
			return onlineclass.NotFound
		}
		defer f.Close()
		fi, err := f.Stat()
		if err != nil {
			return err
		}
		name := strings.TrimSpace(rec.Title)
		if name == "" {
			name = "ضبط کلاس"
		}
		name += " " + rec.StartedAt.Format("2006-01-02") + ".mp4"
		w.Header().Set("Content-Type", "video/mp4")
		w.Header().Set("Content-Disposition", fmt.Sprintf("attachment; filename*=UTF-8''%s", strings.ReplaceAll(name, " ", "%20")))
		http.ServeContent(w, r, name, fi.ModTime(), f)
		return nil
	})
	handle("DELETE "+root+"/recordings/{id}", func(w http.ResponseWriter, r *http.Request, h []byte, c string) error {
		if err := s.DeleteRecording(r.Context(), h, c, r.PathValue("id")); err != nil {
			return err
		}
		w.WriteHeader(204)
		return nil
	})
	return mux
}
