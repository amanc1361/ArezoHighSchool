package httpapi

import (
	"arezo/internal/access"
	"arezo/internal/attendance"
	"crypto/sha256"
	"errors"
	"net/http"
	"strconv"
)

func AttendanceRoutes(base http.Handler, s attendance.Service) http.Handler {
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
			var rule attendance.RuleError
			switch {
			case e == nil:
			case errors.Is(e, access.Denied):
				problem(w, 403, "اختیار دسترسی به دفتر این جلسه را ندارید.")
			case errors.Is(e, attendance.Missing):
				problem(w, 404, "جلسه در محدودهٔ دسترسی شما پیدا نشد.")
			case errors.Is(e, attendance.Invalid):
				problem(w, 422, "وضعیت، بازه، دقایق تأخیر و دلیل عملیات را بررسی کنید.")
			case errors.Is(e, attendance.Conflict):
				problem(w, 409, "دفتر تغییر کرده است. بازخوانی کنید؛ تغییرات محلی هنوز ذخیره نشده‌اند.")
			case errors.As(e, &rule):
				problem(w, 422, rule.Message)
			default:
				internal(w, e)
			}
		})
	}
	number := func(r *http.Request, k string) int { n, _ := strconv.Atoi(r.URL.Query().Get(k)); return n }
	root := "/api/centers/{center}/attendance"
	handle("GET "+root+"/context", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		v, e := s.Context(r.Context(), h, r.PathValue("center"))
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("GET "+root, func(w http.ResponseWriter, r *http.Request, h []byte) error {
		q := r.URL.Query()
		v, e := s.List(r.Context(), h, r.PathValue("center"), attendance.Query{StartsOn: q.Get("startsOn"), EndsOn: q.Get("endsOn"), Search: q.Get("q"), Page: number(r, "page")})
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("GET "+root+"/{id}", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		v, e := s.Detail(r.Context(), h, r.PathValue("center"), r.PathValue("id"), r.URL.Query().Get("q"), number(r, "page"), number(r, "eventsPage"))
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("POST "+root+"/{id}", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		var cmd attendance.Command
		if !decodeRecordLimit(w, r, &cmd, 2<<20) {
			return attendance.Invalid
		}
		v, e := s.Apply(r.Context(), h, r.PathValue("center"), r.PathValue("id"), cmd)
		if e == nil {
			output(w, 200, map[string]int{"revision": v})
		}
		return e
	})
	handle("GET "+root+"/daily", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		q := r.URL.Query()
		v, e := s.Daily(r.Context(), h, r.PathValue("center"), attendance.DailyQuery{Date: q.Get("date"), ClassID: q.Get("class"), Status: q.Get("status"), Search: q.Get("q"), Page: number(r, "page")})
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	return mux
}
