package httpapi

import (
	"arezo/internal/access"
	"arezo/internal/weekly"
	"crypto/sha256"
	"errors"
	"net/http"
	"strconv"
)

func PublicationRoutes(base http.Handler, s weekly.PublicationService) http.Handler {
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
				problem(w, 403, "اختیار مشاهده، انتشار یا لغو این برنامه را ندارید.")
			case errors.Is(e, weekly.Invalid):
				problem(w, 422, "بازه، نسخه و دلیل عملیات را بررسی کنید.")
			case errors.Is(e, weekly.Conflict):
				problem(w, 409, "نسخه یا درخواست تغییر کرده است؛ بازخوانی و دوباره بررسی کنید.")
			case errors.Is(e, weekly.Missing):
				problem(w, 404, "نسخه یا بررسی نهایی در این مرکز پیدا نشد.")
			case errors.As(e, &rule):
				problem(w, 422, rule.Message)
			default:
				internal(w, e)
			}
		})
	}
	page := func(r *http.Request) int { p, _ := strconv.Atoi(r.URL.Query().Get("page")); return p }
	root := "/api/centers/{center}/calendar-publications"
	handle("GET /api/centers/{center}/calendar-agenda/context", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		v, e := s.Context(r.Context(), h, r.PathValue("center"))
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("POST /api/centers/{center}/weekly-plans/{id}/prepare-publication", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		var q weekly.PreviewQuery
		if !decodeRecord(w, r, &q) {
			return weekly.Invalid
		}
		v, e := s.Prepare(r.Context(), h, r.PathValue("center"), r.PathValue("id"), q)
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("POST "+root, func(w http.ResponseWriter, r *http.Request, h []byte) error {
		var cmd weekly.PublishCommand
		if !decodeRecord(w, r, &cmd) {
			return weekly.Invalid
		}
		v, e := s.Publish(r.Context(), h, r.PathValue("center"), cmd)
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("GET "+root, func(w http.ResponseWriter, r *http.Request, h []byte) error {
		v, e := s.Publications(r.Context(), h, r.PathValue("center"), r.URL.Query().Get("planId"), page(r))
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("GET "+root+"/{id}/print", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		v, e := s.Print(r.Context(), h, r.PathValue("center"), r.PathValue("id"))
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("GET "+root+"/{id}", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		v, e := s.Published(r.Context(), h, r.PathValue("center"), r.PathValue("id"), page(r))
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("POST "+root+"/{id}/withdraw", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		var cmd weekly.WithdrawCommand
		if !decodeRecord(w, r, &cmd) {
			return weekly.Invalid
		}
		v, e := s.Withdraw(r.Context(), h, r.PathValue("center"), r.PathValue("id"), cmd)
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("GET /api/centers/{center}/calendar-agenda", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		v, e := s.Agenda(r.Context(), h, r.PathValue("center"), r.URL.Query().Get("startsOn"), r.URL.Query().Get("endsOn"), page(r))
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	return mux
}
