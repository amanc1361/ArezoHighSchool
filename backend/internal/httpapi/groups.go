package httpapi

import (
	"arezo/internal/identity"
	"encoding/json"
	"errors"
	"io"
	"mime"
	"net/http"
)

func (h handler) groups(w http.ResponseWriter, r *http.Request) {
	cookie, err := r.Cookie(cookieName)
	if err != nil {
		problem(w, 401, "ابتدا وارد مرکز شوید.")
		return
	}
	center := r.PathValue("center")
	if r.Method == http.MethodGet {
		var p identity.Policy
		p, err = h.service.GroupPolicy(r.Context(), cookie.Value, center)
		if err == nil {
			output(w, 200, p)
			return
		}
	} else {
		typ, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
		if typ != "application/json" {
			problem(w, 415, "قالب درخواست معتبر نیست.")
			return
		}
		var p identity.Policy
		d := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20))
		d.DisallowUnknownFields()
		if d.Decode(&p) != nil || d.Decode(&struct{}{}) != io.EOF {
			problem(w, 400, "فرم دسترسی معتبر نیست.")
			return
		}
		err = h.service.SaveGroupPolicy(r.Context(), cookie.Value, center, p)
		if err == nil {
			w.WriteHeader(204)
			return
		}
	}
	switch {
	case errors.Is(err, identity.ErrDenied):
		problem(w, 403, "مدیریت گروه در این مرکز در دسترس نیست.")
	case errors.Is(err, identity.ErrConflict):
		problem(w, 409, "تنظیمات تغییر کرده است. صفحه را بازخوانی کنید.")
	case errors.Is(err, identity.ErrInvalid):
		problem(w, 422, "نام گروه، اعضا و امکانات را بررسی کنید.")
	default:
		internal(w, err)
	}
}
