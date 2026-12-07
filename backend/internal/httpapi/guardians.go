package httpapi

import (
	"arezo/internal/access"
	"arezo/internal/guardians"
	"crypto/sha256"
	"errors"
	"net/http"
	"strconv"
)

func GuardianRoutes(base http.Handler, s guardians.Service) http.Handler {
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
			var rule guardians.RuleError
			switch {
			case e == nil:
				return
			case errors.Is(e, access.Denied):
				problem(w, 403, "ارتباط فعال یا اختیار لازم برای مشاهدهٔ این اطلاعات ندارید.")
			case errors.Is(e, guardians.Invalid):
				problem(w, 422, "ولی، هنرجو، بازه، دسترسی‌ها و دلیل تغییر را بررسی کنید.")
			case errors.Is(e, guardians.Missing):
				problem(w, 404, "رکورد در محدودهٔ مجاز شما پیدا نشد.")
			case errors.Is(e, guardians.Conflict):
				problem(w, 409, "اطلاعات تغییر کرده است؛ صفحه را بازخوانی کنید.")
			case errors.As(e, &rule):
				problem(w, 422, rule.Message)
			default:
				internal(w, e)
			}
		})
	}
	query := func(r *http.Request) guardians.Query {
		q := r.URL.Query()
		page, _ := strconv.Atoi(q.Get("page"))
		return guardians.Query{Search: q.Get("q"), Student: q.Get("student"), Kind: q.Get("kind"), Page: page}
	}
	root := "/api/centers/{center}/guardians"
	handle("GET "+root+"/links", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		v, e := s.List(r.Context(), h, r.PathValue("center"), query(r))
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("GET "+root+"/links/{id}", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		v, e := s.Read(r.Context(), h, r.PathValue("center"), r.PathValue("id"))
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("GET "+root+"/links/{id}/history", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		v, e := s.History(r.Context(), h, r.PathValue("center"), r.PathValue("id"), query(r).Page)
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("GET "+root+"/options", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		v, e := s.Options(r.Context(), h, r.PathValue("center"), query(r))
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("GET "+root+"/context", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		v, e := s.Settings(r.Context(), h, r.PathValue("center"))
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	save := func(w http.ResponseWriter, r *http.Request, h []byte) error {
		var cmd guardians.Command
		if !decodeRecord(w, r, &cmd) {
			return guardians.Invalid
		}
		v, e := s.Save(r.Context(), h, r.PathValue("center"), r.PathValue("id"), cmd)
		if e == nil {
			output(w, 200, v)
		}
		return e
	}
	handle("POST "+root+"/links", save)
	handle("PUT "+root+"/links/{id}", save)
	family := "/api/centers/{center}/family/children"
	handle("GET "+family, func(w http.ResponseWriter, r *http.Request, h []byte) error {
		v, e := s.Children(r.Context(), h, r.PathValue("center"), query(r))
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("GET "+family+"/{student}", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		v, e := s.Child(r.Context(), h, r.PathValue("center"), r.PathValue("student"))
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("GET "+family+"/{student}/years", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		v, e := s.Annuals(r.Context(), h, r.PathValue("center"), r.PathValue("student"), query(r).Page)
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("GET "+family+"/{student}/enrollments/{id}", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		v, e := s.ChildRecord(r.Context(), h, r.PathValue("center"), r.PathValue("student"), r.PathValue("id"))
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	return mux
}
