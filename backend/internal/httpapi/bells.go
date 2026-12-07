package httpapi

import (
	"arezo/internal/access"
	"arezo/internal/timetable"
	"crypto/sha256"
	"errors"
	"net/http"
	"strconv"
)

func BellRoutes(base http.Handler, s timetable.Service) http.Handler {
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
			var rule timetable.RuleError
			switch {
			case e == nil:
			case errors.Is(e, access.Denied):
				problem(w, 403, "اختیار مدیریت یا مشاهدهٔ روزها و زنگ‌ها را ندارید.")
			case errors.Is(e, timetable.Invalid):
				problem(w, 422, "عنوان، دوره، تاریخ، شیفت و زنگ‌های الگو را بررسی کنید.")
			case errors.Is(e, timetable.Missing):
				problem(w, 404, "الگوی زنگ‌ها در این مرکز پیدا نشد.")
			case errors.Is(e, timetable.Conflict):
				problem(w, 409, "اطلاعات تغییر کرده است؛ بازخوانی کنید.")
			case errors.As(e, &rule):
				problem(w, 422, rule.Message)
			default:
				internal(w, e)
			}
		})
	}
	root := "/api/centers/{center}/bell-patterns"
	query := func(r *http.Request) timetable.Query {
		q := r.URL.Query()
		p, _ := strconv.Atoi(q.Get("page"))
		return timetable.Query{YearID: q.Get("yearId"), Search: q.Get("q"), Page: p}
	}
	handle("GET "+root+"/years", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		v, e := s.Options(r.Context(), h, r.PathValue("center"), "years", query(r))
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("GET "+root, func(w http.ResponseWriter, r *http.Request, h []byte) error {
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
	handle("GET "+root+"/{id}/history", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		v, e := s.History(r.Context(), h, r.PathValue("center"), r.PathValue("id"), query(r).Page)
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("GET "+root+"/{id}", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		v, e := s.Read(r.Context(), h, r.PathValue("center"), r.PathValue("id"))
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	save := func(w http.ResponseWriter, r *http.Request, h []byte) error {
		var cmd timetable.Command
		if !decodeRecordLimit(w, r, &cmd, 262144) {
			return timetable.Invalid
		}
		v, e := s.Save(r.Context(), h, r.PathValue("center"), r.PathValue("id"), cmd)
		if e == nil {
			output(w, 200, v)
		}
		return e
	}
	handle("POST "+root, save)
	handle("PUT "+root+"/{id}", save)
	return mux
}
