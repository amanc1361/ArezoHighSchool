package httpapi

import (
	"arezo/internal/identity"
	"encoding/json"
	"errors"
	"io"
	"mime"
	"net/http"
)

func credentialInput(w http.ResponseWriter, r *http.Request, value any) bool {
	typ, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if typ != "application/json" {
		problem(w, 415, "قالب درخواست معتبر نیست.")
		return false
	}
	d := json.NewDecoder(http.MaxBytesReader(w, r.Body, 8192))
	d.DisallowUnknownFields()
	if d.Decode(value) != nil || d.Decode(&struct{}{}) != io.EOF {
		problem(w, 400, "اطلاعات فرم معتبر نیست.")
		return false
	}
	return true
}
func credentialResult(w http.ResponseWriter, err error) {
	switch {
	case err == nil:
		w.WriteHeader(204)
	case errors.Is(err, identity.ErrDenied):
		problem(w, 403, "دسترسی ندارید یا رمز فعلی درست نیست؛ بازنشانی رمز مدیر اصلی فقط با خود مدیر اصلی است.")
	case errors.Is(err, identity.ErrInvalid):
		problem(w, 422, "اطلاعات، رمز یا تکرار رمز را بررسی کنید.")
	case errors.Is(err, identity.ErrConflict):
		problem(w, 409, "نام کاربری یا شماره موبایل قبلاً ثبت شده است.")
	case errors.Is(err, identity.ErrMissing):
		problem(w, 404, "کاربر در این مرکز پیدا نشد.")
	default:
		internal(w, err)
	}
}
func credentialCookie(w http.ResponseWriter, r *http.Request) (string, bool) {
	c, err := r.Cookie(cookieName)
	if err != nil {
		problem(w, 401, "ابتدا وارد مرکز شوید.")
		return "", false
	}
	return c.Value, true
}
func (h handler) createMember(w http.ResponseWriter, r *http.Request) {
	token, ok := credentialCookie(w, r)
	if !ok {
		return
	}
	var p identity.NewMember
	if !credentialInput(w, r, &p) {
		return
	}
	credentialResult(w, h.service.CreateMember(r.Context(), token, r.PathValue("center"), p))
}
func (h handler) resetMemberPassword(w http.ResponseWriter, r *http.Request) {
	token, ok := credentialCookie(w, r)
	if !ok {
		return
	}
	var p identity.PasswordReset
	if !credentialInput(w, r, &p) {
		return
	}
	credentialResult(w, h.service.ResetMemberPassword(r.Context(), token, r.PathValue("center"), r.PathValue("username"), p))
}
func (h handler) changePassword(w http.ResponseWriter, r *http.Request) {
	token, ok := credentialCookie(w, r)
	if !ok {
		return
	}
	var p identity.PasswordChange
	if !credentialInput(w, r, &p) {
		return
	}
	credentialResult(w, h.service.ChangePassword(r.Context(), token, r.PathValue("center"), p))
}
