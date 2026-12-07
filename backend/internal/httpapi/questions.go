package httpapi

import (
	"arezo/internal/access"
	"arezo/internal/questions"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"io"
	"mime"
	"net/http"
	"strconv"
)

func QuestionRoutes(base http.Handler, s questions.Service, images questions.Images) http.Handler {
	mux := http.NewServeMux()
	mux.Handle("/", base)
	handle := func(route string, run func(http.ResponseWriter, *http.Request, []byte) error) {
		mux.HandleFunc(route, func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Cache-Control", "private,no-store")
			w.Header().Set("X-Content-Type-Options", "nosniff")
			c, e := r.Cookie(cookieName)
			if e != nil {
				problem(w, 401, "ابتدا وارد مرکز شوید.")
				return
			}
			hash := sha256.Sum256([]byte(c.Value))
			e = run(w, r, hash[:])
			switch {
			case e == nil:
				return
			case errors.Is(e, access.Denied):
				problem(w, 403, "اختیار این عملیات را در مرکز انتخابی ندارید.")
			case errors.Is(e, questions.Missing):
				problem(w, 404, "سؤال یا تصویر پیدا نشد.")
			case errors.Is(e, questions.Conflict):
				problem(w, 409, "نسخهٔ سؤال تغییر کرده است. ابتدا نسخهٔ تازه را بازخوانی کنید.")
			case errors.Is(e, questions.Invalid):
				problem(w, 422, "صورت سؤال، گزینه‌ها، کلید، بارم و مشخصات تصویر را بررسی کنید.")
			default:
				internal(w, e)
			}
		})
	}
	root := "/api/centers/{center}/questions"
	handle("GET "+root, func(w http.ResponseWriter, r *http.Request, hash []byte) error {
		page, _ := strconv.Atoi(r.URL.Query().Get("page"))
		p, e := s.List(r.Context(), hash, r.PathValue("center"), questions.Query{Search: r.URL.Query().Get("q"), Page: page})
		if e == nil {
			output(w, 200, p)
		}
		return e
	})
	handle("GET "+root+"/{id}", func(w http.ResponseWriter, r *http.Request, hash []byte) error {
		version, e := strconv.Atoi(r.URL.Query().Get("version"))
		if r.URL.Query().Has("version") && e != nil {
			return questions.Invalid
		}
		p, e := s.Read(r.Context(), hash, r.PathValue("center"), r.PathValue("id"), version)
		if e == nil {
			output(w, 200, p)
		}
		return e
	})
	save := func(w http.ResponseWriter, r *http.Request, hash []byte) error {
		typ, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
		if typ != "application/json" {
			return questions.Invalid
		}
		var c questions.Command
		d := json.NewDecoder(http.MaxBytesReader(w, r.Body, 131072))
		d.DisallowUnknownFields()
		if d.Decode(&c) != nil || d.Decode(&struct{}{}) != io.EOF {
			return questions.Invalid
		}
		p, e := s.Save(r.Context(), hash, r.PathValue("center"), r.PathValue("id"), c)
		if e == nil {
			output(w, 200, p)
		}
		return e
	}
	handle("POST "+root, save)
	handle("PUT "+root+"/{id}", save)
	handle("POST "+root+"/images", func(w http.ResponseWriter, r *http.Request, hash []byte) error {
		r.Body = http.MaxBytesReader(w, r.Body, 4<<20)
		if r.ParseMultipartForm(4<<20) != nil {
			return questions.Invalid
		}
		defer r.MultipartForm.RemoveAll()
		file, _, e := r.FormFile("image")
		if e != nil {
			return questions.Invalid
		}
		defer file.Close()
		data, e := io.ReadAll(io.LimitReader(file, (3<<20)+1))
		if e != nil {
			return e
		}
		id, e := images.Upload(r.Context(), hash, r.PathValue("center"), data)
		if e == nil {
			output(w, 201, map[string]string{"id": id})
		}
		return e
	})
	handle("GET "+root+"/images/{image}", func(w http.ResponseWriter, r *http.Request, hash []byte) error {
		typ, data, e := images.Load(r.Context(), hash, r.PathValue("center"), r.PathValue("image"))
		if e == nil {
			w.Header().Set("Content-Type", typ)
			w.Write(data)
		}
		return e
	})
	return mux
}
