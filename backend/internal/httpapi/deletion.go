package httpapi

import (
	"arezo/internal/access"
	"arezo/internal/deletion"
	"crypto/sha256"
	"errors"
	"net/http"
	"strconv"
)

func DeletionRoutes(base http.Handler, s deletion.Service) http.Handler {
	mux := http.NewServeMux()
	mux.Handle("/", base)
	handle := func(pattern string, run func(http.ResponseWriter, *http.Request, []byte) error) {
		mux.HandleFunc(pattern, func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Cache-Control", "private,no-store")
			w.Header().Set("X-Content-Type-Options", "nosniff")
			cookie, e := r.Cookie(cookieName)
			if e != nil {
				problem(w, 401, "ابتدا وارد مرکز شوید.")
				return
			}
			h := sha256.Sum256([]byte(cookie.Value))
			e = run(w, r, h[:])
			var rule deletion.RuleError
			switch {
			case e == nil:
				return
			case errors.Is(e, access.Denied):
				problem(w, 403, "اختیار حذف یا بازیابی این بخش را ندارید.")
			case errors.Is(e, deletion.Missing):
				problem(w, 404, "رکورد در این مرکز پیدا نشد.")
			case errors.Is(e, deletion.Invalid):
				problem(w, 422, "درخواست حذف معتبر نیست.")
			case errors.Is(e, deletion.Conflict):
				problem(w, 409, "اطلاعات یا وابستگی‌ها تغییر کرده است؛ پیش‌نمایش را دوباره باز کنید.")
			case errors.As(e, &rule):
				problem(w, 409, rule.Message)
			default:
				internal(w, e)
			}
		})
	}
	root := "/api/centers/{center}/deletions"
	handle("GET "+root, func(w http.ResponseWriter, r *http.Request, h []byte) error {
		q := r.URL.Query()
		page, _ := strconv.Atoi(q.Get("page"))
		v, e := s.List(r.Context(), h, r.PathValue("center"), q.Get("resource"), q.Get("q"), q.Get("mode") == "deleted", page)
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("GET "+root+"/{resource}/{key}", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		action := r.URL.Query().Get("action")
		if action == "" {
			action = "delete"
		}
		v, e := s.Preview(r.Context(), h, r.PathValue("center"), r.PathValue("resource"), r.PathValue("key"), action)
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	mutate := func(action string) func(http.ResponseWriter, *http.Request, []byte) error {
		return func(w http.ResponseWriter, r *http.Request, h []byte) error {
			var cmd deletion.Command
			if !decodeRecord(w, r, &cmd) {
				return deletion.Invalid
			}
			e := s.Apply(r.Context(), h, r.PathValue("center"), r.PathValue("resource"), r.PathValue("key"), action, cmd)
			if e == nil {
				output(w, 200, map[string]bool{"ok": true})
			}
			return e
		}
	}
	handle("DELETE "+root+"/{resource}/{key}", mutate("delete"))
	handle("POST "+root+"/{resource}/{key}/restore", mutate("restore"))
	return mux
}
