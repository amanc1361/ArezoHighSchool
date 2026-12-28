package httpapi

import (
	"arezo/internal/identity"
	"errors"
	"io"
	"net/http"
	"strconv"
)

func (h handler) getProfile(w http.ResponseWriter, r *http.Request) {
	token, ok := credentialCookie(w, r)
	if !ok {
		return
	}
	p, err := h.service.Profile(r.Context(), token, r.PathValue("center"))
	if errors.Is(err, identity.ErrDenied) {
		problem(w, 403, "نشست یا دسترسی شما به این مرکز معتبر نیست.")
		return
	}
	if err != nil {
		internal(w, err)
		return
	}
	output(w, 200, p)
}

func (h handler) updateProfile(w http.ResponseWriter, r *http.Request) {
	token, ok := credentialCookie(w, r)
	if !ok {
		return
	}
	var p identity.ProfileUpdate
	if !credentialInput(w, r, &p) {
		return
	}
	updated, err := h.service.UpdateProfile(r.Context(), token, r.PathValue("center"), p)
	switch {
	case err == nil:
		output(w, 200, updated)
	case errors.Is(err, identity.ErrConflict):
		problem(w, 409, "این شماره موبایل در این مرکز قبلاً ثبت شده است.")
	case errors.Is(err, identity.ErrInvalid):
		problem(w, 422, "نام و شماره موبایل (با ۰۹ شروع شود) را بررسی کنید.")
	case errors.Is(err, identity.ErrDenied):
		problem(w, 403, "تغییر نام برای نقش شما مجاز نیست یا نشست معتبر نیست.")
	default:
		internal(w, err)
	}
}

func (h handler) uploadAvatar(w http.ResponseWriter, r *http.Request) {
	token, ok := credentialCookie(w, r)
	if !ok {
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, identity.MaxAvatarBytes+(1<<20))
	if err := r.ParseMultipartForm(identity.MaxAvatarBytes); err != nil {
		problem(w, 413, "حجم تصویر نباید بیشتر از ۲ مگابایت باشد.")
		return
	}
	file, _, err := r.FormFile("avatar")
	if err != nil {
		problem(w, 422, "تصویر پروفایل را انتخاب کنید.")
		return
	}
	defer file.Close()
	data, err := io.ReadAll(io.LimitReader(file, identity.MaxAvatarBytes+1))
	if err != nil || len(data) > identity.MaxAvatarBytes {
		problem(w, 413, "حجم تصویر نباید بیشتر از ۲ مگابایت باشد.")
		return
	}
	version, err := h.service.SetAvatar(r.Context(), token, r.PathValue("center"), data)
	switch {
	case err == nil:
		output(w, 200, map[string]any{"hasAvatar": true, "avatarVersion": version})
	case errors.Is(err, identity.ErrInvalid):
		problem(w, 422, "فقط تصویر PNG، JPEG یا WebP تا ۲ مگابایت مجاز است.")
	case errors.Is(err, identity.ErrDenied):
		problem(w, 403, "نشست یا دسترسی شما به این مرکز معتبر نیست.")
	default:
		internal(w, err)
	}
}

func (h handler) getAvatar(w http.ResponseWriter, r *http.Request) {
	token, ok := credentialCookie(w, r)
	if !ok {
		return
	}
	data, typ, version, err := h.service.Avatar(r.Context(), token, r.PathValue("center"))
	switch {
	case err == nil:
		w.Header().Set("Content-Type", typ)
		w.Header().Set("Cache-Control", "private, max-age=86400")
		w.Header().Set("ETag", `"`+strconv.FormatInt(version, 10)+`"`)
		if r.Header.Get("If-None-Match") == `"`+strconv.FormatInt(version, 10)+`"` {
			w.WriteHeader(304)
			return
		}
		w.Write(data)
	case errors.Is(err, identity.ErrMissing):
		problem(w, 404, "تصویر پروفایل ثبت نشده است.")
	case errors.Is(err, identity.ErrDenied):
		problem(w, 403, "نشست یا دسترسی شما به این مرکز معتبر نیست.")
	default:
		internal(w, err)
	}
}

func (h handler) deleteAvatar(w http.ResponseWriter, r *http.Request) {
	token, ok := credentialCookie(w, r)
	if !ok {
		return
	}
	credentialResult(w, h.service.DeleteAvatar(r.Context(), token, r.PathValue("center")))
}

func (h handler) deleteOtherSessions(w http.ResponseWriter, r *http.Request) {
	token, ok := credentialCookie(w, r)
	if !ok {
		return
	}
	removed, err := h.service.DeleteOtherSessions(r.Context(), token, r.PathValue("center"))
	switch {
	case err == nil:
		output(w, 200, map[string]int{"removed": removed, "sessions": 1})
	case errors.Is(err, identity.ErrDenied):
		problem(w, 403, "نشست یا دسترسی شما به این مرکز معتبر نیست.")
	default:
		internal(w, err)
	}
}
