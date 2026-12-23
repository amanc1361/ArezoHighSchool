package httpapi

import (
	"arezo/internal/access"
	"arezo/internal/sitecontent"
	"crypto/sha256"
	"errors"
	"mime"
	"net/http"
	"strconv"
)

func siteMessageRoutes(mux *http.ServeMux, s sitecontent.Service) {
	handle := func(pattern string, run func(http.ResponseWriter, *http.Request, sitecontent.Service, []byte) error) {
		mux.HandleFunc(pattern, func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Cache-Control", "private,no-store")
			w.Header().Set("X-Content-Type-Options", "nosniff")
			store := s
			store.Center = r.PathValue("center")
			var hash []byte
			if r.Method == "POST" && r.PathValue("id") == "" {
				typ, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
				if typ != "application/json" {
					problem(w, 415, "قالب پیام معتبر نیست.")
					return
				}
			} else {
				cookie, e := r.Cookie(cookieName)
				if e != nil {
					problem(w, 401, "ابتدا وارد سامانه شوید.")
					return
				}
				h := sha256.Sum256([]byte(cookie.Value))
				hash = h[:]
			}
			e := run(w, r, store, hash)
			switch {
			case e == nil:
			case errors.Is(e, sitecontent.Invalid):
				problem(w, 422, "نام، ایمیل و متن پیام را بررسی کنید؛ متن باید بین ۵ تا ۵۰۰۰ نویسه باشد.")
			case errors.Is(e, sitecontent.Conflict):
				problem(w, 409, "اطلاعات تغییر کرده است؛ فهرست را بازخوانی کنید.")
			case errors.Is(e, sitecontent.Limited):
				w.Header().Set("Retry-After", "3600")
				problem(w, 429, "تعداد پیام‌های این بازه به سقف مجاز رسیده است؛ بعداً دوباره تلاش کنید.")
			case errors.Is(e, access.Denied):
				problem(w, 403, "اختیار پیگیری پیام‌های این مجموعه را ندارید.")
			default:
				internal(w, e)
			}
		})
	}
	handle("POST /api/sites/{center}/messages", func(w http.ResponseWriter, r *http.Request, store sitecontent.Service, _ []byte) error {
		var p sitecontent.MessageInput
		if !decodeRecordLimit(w, r, &p, 32<<10) {
			return sitecontent.Invalid
		}
		v, e := store.SubmitMessage(r.Context(), p)
		if e == nil {
			output(w, 201, v)
		}
		return e
	})
	handle("GET /api/centers/{center}/site-messages", func(w http.ResponseWriter, r *http.Request, store sitecontent.Service, h []byte) error {
		page, _ := strconv.Atoi(r.URL.Query().Get("page"))
		v, e := store.Messages(r.Context(), h, page, r.URL.Query().Get("state"), r.URL.Query().Get("q"))
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("POST /api/centers/{center}/site-messages/{id}", func(w http.ResponseWriter, r *http.Request, store sitecontent.Service, h []byte) error {
		var p sitecontent.MessageAction
		if !decodeRecord(w, r, &p) {
			return sitecontent.Invalid
		}
		e := store.ChangeMessage(r.Context(), h, r.PathValue("id"), p)
		if e == nil {
			output(w, 200, map[string]bool{"ok": true})
		}
		return e
	})
}
