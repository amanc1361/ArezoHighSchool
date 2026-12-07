package httpapi

import (
	"arezo/internal/access"
	"arezo/internal/weekly"
	"crypto/sha256"
	"errors"
	"net/http"
	"strconv"
)

func ChangeRoutes(base http.Handler, s weekly.ChangeService) http.Handler {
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
			var rule weekly.RuleError
			switch {
			case e == nil:
			case errors.Is(e, access.Denied):
				problem(w, 403, "اختیار اصلاح یا مشاهدهٔ سابقهٔ این جلسه را ندارید.")
			case errors.Is(e, weekly.Missing):
				problem(w, 404, "جلسه در این مرکز پیدا نشد.")
			case errors.Is(e, weekly.Invalid):
				problem(w, 422, "نوع عملیات، تاریخ، ساعت و دلیل را بررسی کنید.")
			case errors.Is(e, weekly.Conflict):
				problem(w, 409, "جلسه یا دفتر آن تغییر کرده است؛ بازخوانی و دوباره بررسی کنید.")
			case errors.As(e, &rule):
				problem(w, 422, rule.Message)
			default:
				internal(w, e)
			}
		})
	}
	number := func(r *http.Request) int { n, _ := strconv.Atoi(r.URL.Query().Get("page")); return n }
	root := "/api/centers/{center}/session-changes/{id}"
	handle("GET "+root, func(w http.ResponseWriter, r *http.Request, h []byte) error {
		v, e := s.Detail(r.Context(), h, r.PathValue("center"), r.PathValue("id"), number(r))
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("GET "+root+"/spaces", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		v, e := s.Spaces(r.Context(), h, r.PathValue("center"), r.PathValue("id"), r.URL.Query().Get("q"), number(r))
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("POST "+root+"/check", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		var v weekly.ChangeInput
		if !decodeRecord(w, r, &v) {
			return weekly.Invalid
		}
		out, e := s.Check(r.Context(), h, r.PathValue("center"), r.PathValue("id"), v)
		if e == nil {
			output(w, 200, out)
		}
		return e
	})
	handle("POST "+root, func(w http.ResponseWriter, r *http.Request, h []byte) error {
		var v weekly.ChangeCommand
		if !decodeRecord(w, r, &v) {
			return weekly.Invalid
		}
		out, e := s.Apply(r.Context(), h, r.PathValue("center"), r.PathValue("id"), v)
		if e == nil {
			output(w, 200, out)
		}
		return e
	})
	return mux
}
