package httpapi

import (
	"arezo/internal/access"
	"arezo/internal/attempts"
	"crypto/sha256"
	"errors"
	"io"
	"mime"
	"net/http"
)

func AttemptRoutes(base http.Handler, s attempts.Store) http.Handler {
	mux := http.NewServeMux()
	mux.Handle("/", base)
	handle := func(route string, run func(http.ResponseWriter, *http.Request, []byte) error) {
		mux.HandleFunc(route, func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Cache-Control", "private,no-store")
			w.Header().Set("X-Content-Type-Options", "nosniff")
			cookie, e := r.Cookie(cookieName)
			if e != nil {
				problem(w, 401, "ابتدا وارد مرکز شوید.")
				return
			}
			h := sha256.Sum256([]byte(cookie.Value))
			e = run(w, r, h[:])
			switch {
			case e == nil:
				return
			case errors.Is(e, access.Denied):
				problem(w, 403, "دسترسی شرکت در این آزمون را ندارید.")
			case errors.Is(e, attempts.Missing):
				problem(w, 404, "آزمون یا تلاش در دسترس نیست.")
			case errors.Is(e, attempts.Conflict):
				problem(w, 409, "پاسخ‌برگ در پنجرهٔ دیگری تغییر کرده است. وضعیت ثبت‌شده را بازخوانی کنید.")
			case errors.Is(e, attempts.Closed):
				problem(w, 410, "زمان پاسخ‌گویی تمام شده یا پاسخ‌برگ تحویل شده است. رسید را بازخوانی کنید.")
			case errors.Is(e, attempts.Invalid):
				problem(w, 422, "پاسخ، فایل یا جابه‌جایی سؤال معتبر نیست.")
			default:
				internal(w, e)
			}
		})
	}
	root := "/api/centers/{center}"
	handle("GET "+root+"/participation/{exam}", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		v, e := s.Lobby(r.Context(), h, r.PathValue("center"), r.PathValue("exam"))
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("POST "+root+"/participation/{exam}/start", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		var in struct {
			RequestID string `json:"requestId"`
		}
		if !decodeExam(w, r, &in) {
			return attempts.Invalid
		}
		v, e := s.Start(r.Context(), h, r.PathValue("center"), r.PathValue("exam"), in.RequestID)
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("GET "+root+"/attempts/{id}", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		v, e := s.Read(r.Context(), h, r.PathValue("center"), r.PathValue("id"))
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("PUT "+root+"/attempts/{id}", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		var in attempts.Command
		if !decodeExam(w, r, &in) {
			return attempts.Invalid
		}
		v, e := s.Save(r.Context(), h, r.PathValue("center"), r.PathValue("id"), in)
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("POST "+root+"/attempts/{id}/submit", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		var in struct {
			Revision int `json:"revision"`
		}
		if !decodeExam(w, r, &in) {
			return attempts.Invalid
		}
		v, e := s.Submit(r.Context(), h, r.PathValue("center"), r.PathValue("id"), in.Revision)
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("POST "+root+"/attempts/{id}/files/{question}", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		if r.Header.Get("X-Arezo-Request") != "candidate" {
			return attempts.Invalid
		}
		r.Body = http.MaxBytesReader(w, r.Body, (8<<20)+(64<<10))
		if e := r.ParseMultipartForm(1 << 20); e != nil {
			if r.MultipartForm != nil {
				r.MultipartForm.RemoveAll()
			}
			return attempts.Invalid
		}
		defer r.MultipartForm.RemoveAll()
		f, header, e := r.FormFile("file")
		if e != nil {
			return attempts.Invalid
		}
		defer f.Close()
		data, e := io.ReadAll(io.LimitReader(f, (8<<20)+1))
		if e != nil {
			return attempts.Invalid
		}
		v, e := s.Upload(r.Context(), h, r.PathValue("center"), r.PathValue("id"), r.PathValue("question"), r.URL.Query().Get("requestId"), header.Filename, data)
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("GET "+root+"/attempts/{id}/files/{file}", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		f, data, e := s.Download(r.Context(), h, r.PathValue("center"), r.PathValue("id"), r.PathValue("file"))
		if e == nil {
			w.Header().Set("Content-Type", f.Mime)
			w.Header().Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": f.Name}))
			w.Write(data)
		}
		return e
	})
	handle("GET "+root+"/attempts/{id}/images/{image}", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		typ, data, e := s.Image(r.Context(), h, r.PathValue("center"), r.PathValue("id"), r.PathValue("image"))
		if e == nil {
			w.Header().Set("Content-Type", typ)
			w.Write(data)
		}
		return e
	})
	return mux
}
