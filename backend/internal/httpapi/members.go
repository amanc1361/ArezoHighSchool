package httpapi

import (
	"arezo/internal/identity"
	"encoding/json"
	"errors"
	"io"
	"mime"
	"net/http"
	"strconv"
)

func (h handler) members(w http.ResponseWriter, r *http.Request) {
	cookie, err := r.Cookie(cookieName)
	if err != nil {
		problem(w, 401, "ابتدا وارد مرکز شوید.")
		return
	}
	center := r.PathValue("center")
	if r.Method == http.MethodGet {
		var d identity.Directory
		page, _ := strconv.Atoi(r.URL.Query().Get("page"))
		if page < 1 {
			page = 1
		}
		if page > 100000 {
			page = 100000
		}
		d, err = h.service.Directory(r.Context(), cookie.Value, center, identity.MemberQuery{Search: r.URL.Query().Get("q"), Username: r.URL.Query().Get("user"), Page: page})
		if err == nil {
			output(w, 200, d)
			return
		}
	} else {
		typ, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
		if typ != "application/json" {
			problem(w, 415, "قالب درخواست معتبر نیست.")
			return
		}
		var p identity.AccessChange
		dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 8192))
		dec.DisallowUnknownFields()
		if dec.Decode(&p) != nil || dec.Decode(&struct{}{}) != io.EOF {
			problem(w, 400, "اطلاعات فرم معتبر نیست.")
			return
		}
		err = h.service.ChangeMember(r.Context(), cookie.Value, center, r.PathValue("username"), p)
		if err == nil {
			w.WriteHeader(204)
			return
		}
	}
	switch {
	case errors.Is(err, identity.ErrDenied):
		problem(w, 403, "این تغییر در سطح دسترسی شما نیست؛ اعطای نقش مدیر یا اختیار کامل و تغییر مدیر اصلی فقط با مدیر اصلی مرکز است.")
	case errors.Is(err, identity.ErrInvalid):
		problem(w, 422, "نقش، اختیارها و وضعیت عضویت را بررسی کنید.")
	case errors.Is(err, identity.ErrMissing):
		problem(w, 404, "عضو در این مرکز پیدا نشد.")
	case errors.Is(err, identity.ErrConflict):
		problem(w, 409, "عضویت تغییر کرده است. اطلاعات تازه را بازخوانی کنید.")
	case errors.Is(err, identity.ErrLastAdmin):
		problem(w, 409, "ابتدا مدیر فعال دیگری تعیین کنید.")
	default:
		internal(w, err)
	}
}

func (h handler) createRole(w http.ResponseWriter, r *http.Request) {
	cookie, e := r.Cookie(cookieName)
	if e != nil {
		problem(w, 401, "وارد مرکز شوید.")
		return
	}
	var p identity.NewRole
	d := json.NewDecoder(http.MaxBytesReader(w, r.Body, 16384))
	d.DisallowUnknownFields()
	if d.Decode(&p) != nil {
		problem(w, 422, "فرم نقش معتبر نیست.")
		return
	}
	e = h.service.CreateRole(r.Context(), cookie.Value, r.PathValue("center"), p)
	switch {
	case e == nil:
		w.WriteHeader(204)
	case errors.Is(e, identity.ErrDenied):
		problem(w, 403, "اختیار تعریف این نقش را ندارید؛ نقش با اختیار کامل فقط با مدیر اصلی مرکز است.")
	case errors.Is(e, identity.ErrInvalid):
		problem(w, 422, "عنوان و اختیارها را بررسی کنید.")
	case errors.Is(e, identity.ErrConflict):
		problem(w, 409, "این عنوان نقش قبلاً ثبت شده است.")
	default:
		internal(w, e)
	}
}
