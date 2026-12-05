package httpapi

import (
	"arezo/internal/mobile"
	"encoding/json"
	"errors"
	"io"
	"mime"
	"net/http"
)

func MobileRoutes(base http.Handler, s *mobile.Service) http.Handler {
	mux := http.NewServeMux()
	mux.Handle("/", base)
	handle := func(route string, run func(http.ResponseWriter, *http.Request, string) error) {
		mux.HandleFunc(route, func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Cache-Control", "no-store")
			token := ""
			if c, e := r.Cookie(cookieName); e == nil {
				token = c.Value
			}
			err := run(w, r, token)
			switch {
			case err == nil:
				return
			case errors.Is(err, mobile.Invalid):
				problem(w, 422, "شماره، کد و اطلاعات فرم را بررسی کنید.")
			case errors.Is(err, mobile.Limited):
				problem(w, 429, "کمی صبر کنید و سپس دوباره درخواست دهید.")
			case errors.Is(err, mobile.Unavailable):
				problem(w, 503, "ارسال پیامک فعال نیست. با مدیر سامانه تماس بگیرید.")
			case errors.Is(err, mobile.Denied):
				problem(w, 403, "کد یا دسترسی معتبر نیست.")
			case errors.Is(err, mobile.Conflict):
				problem(w, 409, "اطلاعات تغییر کرده یا قبلاً ثبت شده است.")
			default:
				internal(w, err)
			}
		})
	}
	handle("POST /api/mobile/invite", func(w http.ResponseWriter, r *http.Request, t string) error {
		var p mobile.Invitation
		if !decodeMobile(w, r, &p) {
			return mobile.Invalid
		}
		e := s.Invite(r.Context(), t, p)
		if e == nil {
			w.WriteHeader(204)
		}
		return e
	})
	handle("POST /api/mobile/request", func(w http.ResponseWriter, r *http.Request, t string) error {
		var p mobile.Request
		if !decodeMobile(w, r, &p) {
			return mobile.Invalid
		}
		id, e := s.Request(r.Context(), p, t)
		if e == nil {
			output(w, 202, map[string]string{"id": id})
		}
		return e
	})
	handle("POST /api/mobile/confirm", func(w http.ResponseWriter, r *http.Request, t string) error {
		var p mobile.Confirm
		if !decodeMobile(w, r, &p) {
			return mobile.Invalid
		}
		e := s.Confirm(r.Context(), p, t)
		if e == nil {
			w.WriteHeader(204)
		}
		return e
	})
	handle("GET /api/sms/settings", func(w http.ResponseWriter, r *http.Request, t string) error {
		v, e := s.Settings(r.Context(), t)
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("PUT /api/sms/settings", func(w http.ResponseWriter, r *http.Request, t string) error {
		var p mobile.SettingsChange
		if !decodeMobile(w, r, &p) {
			return mobile.Invalid
		}
		e := s.SaveSettings(r.Context(), t, p)
		if e == nil {
			w.WriteHeader(204)
		}
		return e
	})
	return mux
}
func decodeMobile(w http.ResponseWriter, r *http.Request, v any) bool {
	typ, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if typ != "application/json" {
		return false
	}
	d := json.NewDecoder(http.MaxBytesReader(w, r.Body, 8192))
	d.DisallowUnknownFields()
	return d.Decode(v) == nil && d.Decode(&struct{}{}) == io.EOF
}
