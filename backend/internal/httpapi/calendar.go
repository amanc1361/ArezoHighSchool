package httpapi

import (
	"arezo/internal/access"
	"arezo/internal/calendar"
	"crypto/sha256"
	"errors"
	"net/http"
	"strconv"
)

func CalendarRoutes(base http.Handler, s calendar.Service) http.Handler {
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
			var rule calendar.RuleError
			switch {
			case e == nil:
			case errors.Is(e, access.Denied):
				problem(w, 403, "اختیار مدیریت یا مشاهدهٔ محدودیت‌های تقویم را ندارید.")
			case errors.Is(e, calendar.Invalid):
				problem(w, 422, "عنوان، منبع، تاریخ، ساعت و دلیل مسدودی را بررسی کنید.")
			case errors.Is(e, calendar.Missing):
				problem(w, 404, "مسدودی در این مرکز پیدا نشد.")
			case errors.Is(e, calendar.Conflict):
				problem(w, 409, "اطلاعات تغییر کرده است؛ بازخوانی کنید.")
			case errors.As(e, &rule):
				problem(w, 422, rule.Message)
			default:
				internal(w, e)
			}
		})
	}
	root := "/api/centers/{center}/calendar"
	query := func(r *http.Request) calendar.Query {
		q := r.URL.Query()
		p, _ := strconv.Atoi(q.Get("page"))
		return calendar.Query{YearID: q.Get("yearId"), Search: q.Get("q"), Date: q.Get("date"), Scope: q.Get("scope"), Page: p}
	}
	handle("GET "+root+"/years", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		v, e := s.Options(r.Context(), h, r.PathValue("center"), "years", query(r))
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("GET "+root+"/blackouts", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		v, e := s.List(r.Context(), h, r.PathValue("center"), query(r))
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("GET "+root+"/options", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		v, e := s.Options(r.Context(), h, r.PathValue("center"), r.URL.Query().Get("kind"), query(r))
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("GET "+root+"/blackouts/{id}/history", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		v, e := s.History(r.Context(), h, r.PathValue("center"), r.PathValue("id"), query(r).Page)
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	save := func(w http.ResponseWriter, r *http.Request, h []byte) error {
		var cmd calendar.Command
		if !decodeRecord(w, r, &cmd) {
			return calendar.Invalid
		}
		v, e := s.Save(r.Context(), h, r.PathValue("center"), r.PathValue("id"), cmd)
		if e == nil {
			output(w, 200, v)
		}
		return e
	}
	handle("POST "+root+"/blackouts", save)
	handle("PUT "+root+"/blackouts/{id}", save)
	handle("POST "+root+"/check", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		var value calendar.Window
		if !decodeRecord(w, r, &value) {
			return calendar.Invalid
		}
		v, e := s.Check(r.Context(), h, r.PathValue("center"), value)
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	return mux
}
