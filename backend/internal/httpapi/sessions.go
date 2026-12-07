package httpapi

import (
	"arezo/internal/access"
	"arezo/internal/sessions"
	"crypto/sha256"
	"errors"
	"net/http"
	"strconv"
)

func SessionRoutes(base http.Handler, s sessions.Service) http.Handler {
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
			switch {
			case e == nil:
			case errors.Is(e, access.Denied):
				problem(w, 403, "اختیار مدیریت یا مشاهدهٔ پیش‌نویس جلسات را ندارید.")
			case errors.Is(e, sessions.Invalid):
				problem(w, 422, "ارائه، فضا، دبیران، تاریخ و ساعت جلسه را بررسی کنید.")
			case errors.Is(e, sessions.Missing):
				problem(w, 404, "پیش‌نویس جلسه در این مرکز پیدا نشد.")
			case errors.Is(e, sessions.Conflict):
				problem(w, 409, "پیش‌نویس تغییر کرده است؛ پیش از ادامه بازخوانی کنید.")
			default:
				internal(w, e)
			}
		})
	}
	root := "/api/centers/{center}/session-drafts"
	query := func(r *http.Request) sessions.Query {
		q := r.URL.Query()
		p, _ := strconv.Atoi(q.Get("page"))
		return sessions.Query{YearID: q.Get("yearId"), OfferingID: q.Get("offeringId"), Kind: q.Get("kind"), Search: q.Get("q"), Date: q.Get("date"), Page: p}
	}
	handle("GET "+root, func(w http.ResponseWriter, r *http.Request, h []byte) error {
		v, e := s.List(r.Context(), h, r.PathValue("center"), query(r))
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
	handle("GET "+root+"/{id}", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		v, e := s.Read(r.Context(), h, r.PathValue("center"), r.PathValue("id"))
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
	save := func(w http.ResponseWriter, r *http.Request, h []byte) error {
		var cmd sessions.Command
		if !decodeRecord(w, r, &cmd) {
			return sessions.Invalid
		}
		v, e := s.Save(r.Context(), h, r.PathValue("center"), r.PathValue("id"), cmd)
		if e == nil {
			output(w, 200, v)
		}
		return e
	}
	handle("POST "+root, save)
	handle("PUT "+root+"/{id}", save)
	handle("POST "+root+"/check", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		var cmd struct {
			ID    string         `json:"id"`
			Value sessions.Input `json:"value"`
		}
		if !decodeRecord(w, r, &cmd) {
			return sessions.Invalid
		}
		v, e := s.Check(r.Context(), h, r.PathValue("center"), cmd.ID, cmd.Value)
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	return mux
}
