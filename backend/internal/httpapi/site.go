package httpapi

import (
	"arezo/internal/sitecontent"
	"bytes"
	"time"
	"encoding/json"
	"errors"
	"io"
	"mime"
	"net/http"
	"strings"
)

func SiteRoutes(base http.Handler, s sitecontent.Service) http.Handler {
	mux := http.NewServeMux()
	mux.Handle("/", base)
	mux.HandleFunc("GET /api/site/media/{id}", func(w http.ResponseWriter, r *http.Request) {
		mime, data, e := s.Media(r.Context(), r.PathValue("id"))
		if e != nil {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Content-Type", mime)
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Cache-Control", "public,max-age=31536000,immutable")
		http.ServeContent(w, r, "", time.Time{}, bytes.NewReader(data))
	})
	upload := func(w http.ResponseWriter, r *http.Request) {
		c, e := r.Cookie(cookieName)
		if e != nil {
			problem(w, 403, "وارد حساب مجاز شوید.")
			return
		}
		r.Body = http.MaxBytesReader(w, r.Body, 32<<20)
		if e = r.ParseMultipartForm(32 << 20); e != nil {
			problem(w, 422, "تصویر PNG یا JPEG تا ۳ مگابایت، یا ویدیو MP4/WebM تا ۳۰ مگابایت باشد.")
			return
		}
		defer r.MultipartForm.RemoveAll()
		file, _, e := r.FormFile("image")
		if e != nil {
			problem(w, 422, "تصویر را انتخاب کنید.")
			return
		}
		defer file.Close()
		data, e := io.ReadAll(io.LimitReader(file, (30<<20)+1))
		if e != nil {
			problem(w, 422, "فایل خوانده نشد.")
			return
		}
		store := s
		store.Center = r.PathValue("center")
		path, e := store.Upload(r.Context(), c.Value, data)
		if e != nil {
			problem(w, 422, "فایل یا دسترسی معتبر نیست.")
			return
		}
		output(w, 201, map[string]string{"url": path})
	}
	mux.HandleFunc("POST /api/site/media", upload)
	mux.HandleFunc("POST /api/sites/{center}/media", upload)
	handler := func(w http.ResponseWriter, r *http.Request) {
		store := s
		store.Center = r.PathValue("center")
		w.Header().Set("Cache-Control", "no-store")
		token := ""
		if c, e := r.Cookie(cookieName); e == nil {
			token = c.Value
		}
		var err error
		if r.Method == "GET" {
			var d sitecontent.Document
			d, err = store.Read(r.Context(), token, strings.HasSuffix(r.URL.Path, "/draft"))
			if err == nil {
				output(w, 200, d)
				return
			}
		} else {
			typ, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
			if typ != "application/json" {
				problem(w, 415, "قالب درخواست معتبر نیست.")
				return
			}
			var d sitecontent.Document
			dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4<<20))
			dec.DisallowUnknownFields()
			if dec.Decode(&d) != nil || dec.Decode(&struct{}{}) != io.EOF {
				problem(w, 422, "اطلاعات محتوا معتبر نیست.")
				return
			}
			err = store.Save(r.Context(), token, d, strings.HasSuffix(r.URL.Path, "/publish"))
			if err == nil {
				w.WriteHeader(204)
				return
			}
		}
		switch {
		case errors.Is(err, sitecontent.Denied):
			problem(w, 403, "اختیار مدیریت محتوای سایت را ندارید.")
		case errors.Is(err, sitecontent.Conflict):
			problem(w, 409, "محتوا توسط کاربر دیگری تغییر کرده است. بازخوانی کنید.")
		case errors.Is(err, sitecontent.Invalid):
			problem(w, 422, "عنوان‌ها، پیوندها و تصاویر را بررسی کنید.")
		default:
			internal(w, err)
		}
	}
	mux.HandleFunc("GET /api/site", handler)
	mux.HandleFunc("GET /api/site/draft", handler)
	mux.HandleFunc("PUT /api/site/draft", handler)
	mux.HandleFunc("POST /api/site/publish", handler)
	mux.HandleFunc("GET /api/sites/{center}", handler)
	mux.HandleFunc("GET /api/sites/{center}/draft", handler)
	mux.HandleFunc("PUT /api/sites/{center}/draft", handler)
	mux.HandleFunc("POST /api/sites/{center}/publish", handler)
	siteMessageRoutes(mux, s)
	return mux
}
