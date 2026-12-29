package httpapi

import (
	"arezo/internal/identity"
	"encoding/json"
	"errors"
	"io"
	"log"
	"mime"
	"net/http"
	"strconv"
)

const cookieName = "arezo_session"

type handler struct {
	service *identity.Service
	secure  bool
}

func New(s *identity.Service, secure bool) http.Handler {
	h := handler{s, secure}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/centers", h.centers)
	mux.HandleFunc("POST /api/centers/{center}/roles", h.createRole)
	mux.HandleFunc("GET /api/centers/{center}/group-policy", h.groups)
	mux.HandleFunc("PUT /api/centers/{center}/group-policy", h.groups)
	mux.HandleFunc("GET /api/centers/{center}/members", h.members)
	mux.HandleFunc("PUT /api/centers/{center}/members/{username}", h.members)
	mux.HandleFunc("POST /api/centers/{center}/members", h.createMember)
	mux.HandleFunc("PUT /api/centers/{center}/members/{username}/password", h.resetMemberPassword)
	mux.HandleFunc("PUT /api/centers/{center}/password", h.changePassword)
	mux.HandleFunc("GET /api/centers/{center}/profile", h.getProfile)
	mux.HandleFunc("PUT /api/centers/{center}/profile", h.updateProfile)
	mux.HandleFunc("POST /api/centers/{center}/profile/avatar", h.uploadAvatar)
	mux.HandleFunc("GET /api/centers/{center}/profile/avatar", h.getAvatar)
	mux.HandleFunc("DELETE /api/centers/{center}/profile/avatar", h.deleteAvatar)
	mux.HandleFunc("DELETE /api/centers/{center}/profile/sessions", h.deleteOtherSessions)
	mux.HandleFunc("POST /api/session", h.login)
	mux.HandleFunc("DELETE /api/session", h.logout)
	mux.HandleFunc("GET /api/centers/{center}/workspace", h.workspace)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		mux.ServeHTTP(w, r)
	})
}
func output(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(v)
}
func problem(w http.ResponseWriter, status int, msg string) {
	output(w, status, map[string]string{"message": msg})
}
func internal(w http.ResponseWriter, err error) {
	log.Print(err)
	problem(w, 500, "ارتباط با سامانه برقرار نشد. دوباره تلاش کنید.")
}
func (h handler) centers(w http.ResponseWriter, r *http.Request) {
	v, e := h.service.Centers(r.Context())
	if e != nil {
		internal(w, e)
		return
	}
	output(w, 200, v)
}
func (h handler) login(w http.ResponseWriter, r *http.Request) {
	typ, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if typ != "application/json" {
		problem(w, 415, "قالب درخواست معتبر نیست.")
		return
	}
	var p struct{ Username, Password, Center string }
	d := json.NewDecoder(http.MaxBytesReader(w, r.Body, 8192))
	d.DisallowUnknownFields()
	if d.Decode(&p) != nil || d.Decode(&struct{}{}) != io.EOF {
		problem(w, 400, "اطلاعات ورود را بررسی کنید.")
		return
	}
	token, e := h.service.Login(r.Context(), p.Username, p.Password, p.Center, clientIP(r))
	if errors.Is(e, identity.ErrLimited) {
		var limited *identity.LimitedError
		if errors.As(e, &limited) && limited.RetryAfter > 0 {
			w.Header().Set("Retry-After", strconv.Itoa(int(limited.RetryAfter.Seconds())+1))
		}
		problem(w, 429, "به دلیل تلاش‌های ناموفق زیاد، ورود موقتاً قفل شده است؛ چند دقیقه صبر کنید و دوباره تلاش کنید.")
		return
	}
	if errors.Is(e, identity.ErrDenied) {
		problem(w, 401, "نام کاربری، رمز یا مرکز انتخابی را بررسی کنید.")
		return
	}
	if e != nil {
		internal(w, e)
		return
	}
	http.SetCookie(w, h.cookie(token, 0))
	w.WriteHeader(204)
}
func (h handler) cookie(value string, age int) *http.Cookie {
	return &http.Cookie{Name: cookieName, Value: value, Path: "/", HttpOnly: true, Secure: h.secure, SameSite: http.SameSiteStrictMode, MaxAge: age}
}
func (h handler) workspace(w http.ResponseWriter, r *http.Request) {
	c, e := r.Cookie(cookieName)
	if e != nil {
		problem(w, 401, "برای ورود به میز کار، وارد مرکز شوید.")
		return
	}
	v, e := h.service.Workspace(r.Context(), c.Value, r.PathValue("center"))
	if errors.Is(e, identity.ErrDenied) {
		problem(w, 403, "نشست یا دسترسی شما به این مرکز معتبر نیست.")
		return
	}
	if e != nil {
		internal(w, e)
		return
	}
	output(w, 200, v)
}
func (h handler) logout(w http.ResponseWriter, r *http.Request) {
	if c, e := r.Cookie(cookieName); e == nil {
		if e = h.service.Logout(r.Context(), c.Value); e != nil {
			internal(w, e)
			return
		}
	}
	http.SetCookie(w, h.cookie("", -1))
	w.WriteHeader(204)
}
