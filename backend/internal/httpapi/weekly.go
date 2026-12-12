package httpapi

import (
	"arezo/internal/access"
	"arezo/internal/sessions"
	"arezo/internal/weekly"
	"crypto/sha256"
	"errors"
	"net/http"
	"strconv"
)

func WeeklyRoutes(base http.Handler, s weekly.Service) http.Handler {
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
				problem(w, 403, "اختیار مدیریت یا مشاهدهٔ جدول هفتگی را ندارید.")
			case errors.Is(e, weekly.Invalid), errors.Is(e, sessions.Invalid):
				problem(w, 422, "عنوان، کلاس‌ها و خانه‌های جدول را بررسی کنید.")
			case errors.Is(e, weekly.Missing):
				problem(w, 404, "طرح هفتگی در این مرکز پیدا نشد.")
			case errors.Is(e, weekly.Conflict):
				problem(w, 409, "اطلاعات تغییر کرده است؛ بازخوانی کنید.")
			case errors.As(e, &rule):
				problem(w, 422, rule.Message)
			default:
				internal(w, e)
			}
		})
	}
	root := "/api/centers/{center}/weekly-plans"
	handle("POST "+root+"/fill-goals", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		var q weekly.GoalQuery
		if !decodeRecordLimit(w, r, &q, 1048576) {
			return weekly.Invalid
		}
		value, err := s.GoalSuggestions(r.Context(), h, r.PathValue("center"), q)
		if err == nil {
			output(w, 200, value)
		}
		return err
	})
	handle("POST "+root+"/replan", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		var q weekly.ReplanQuery
		if !decodeRecordLimit(w, r, &q, 1048576) {
			return weekly.Invalid
		}
		value, err := s.Replan(r.Context(), h, r.PathValue("center"), q)
		if err == nil {
			output(w, 200, value)
		}
		return err
	})
	handle("POST "+root+"/suggest-times", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		var q weekly.SuggestionQuery
		if !decodeRecordLimit(w, r, &q, 1048576) {
			return weekly.Invalid
		}
		v, e := s.Suggest(r.Context(), h, r.PathValue("center"), q)
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	query := func(r *http.Request) weekly.Query {
		q := r.URL.Query()
		p, _ := strconv.Atoi(q.Get("page"))
		return weekly.Query{YearID: q.Get("yearId"), Search: q.Get("q"), Page: p, ClassID: q.Get("classId"), OfferingID: q.Get("offeringId"), PatternID: q.Get("patternId"), PeriodID: q.Get("periodId")}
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
	handle("GET "+root+"/pattern", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		v, e := s.Pattern(r.Context(), h, r.PathValue("center"), r.URL.Query().Get("patternId"))
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("POST "+root+"/check", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		var value struct {
			ID    string       `json:"id"`
			Value weekly.Input `json:"value"`
		}
		if !decodeRecordLimit(w, r, &value, 1048576) {
			return weekly.Invalid
		}
		v, e := s.Check(r.Context(), h, r.PathValue("center"), value.ID, value.Value)
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("POST "+root+"/{id}/preview", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		var q weekly.PreviewQuery
		if !decodeRecord(w, r, &q) {
			return weekly.Invalid
		}
		v, e := s.Preview(r.Context(), h, r.PathValue("center"), r.PathValue("id"), q)
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	save := func(w http.ResponseWriter, r *http.Request, h []byte) error {
		var cmd weekly.Command
		if !decodeRecordLimit(w, r, &cmd, 1048576) {
			return weekly.Invalid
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
