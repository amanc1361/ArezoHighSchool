package httpapi

import (
	"arezo/internal/access"
	"arezo/internal/notifications"
	"crypto/sha256"
	"errors"
	"net/http"
	"strconv"
	"strings"
)

func NotificationRoutes(base http.Handler, s notifications.Store) http.Handler {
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
				problem(w, 403, "اختیار مدیریت یا مشاهدهٔ این اعلان را ندارید.")
			case errors.Is(e, notifications.Invalid):
				if strings.Contains(pattern, "/approvals") {
					problem(w, 422, "انتخاب گیرندگان یا یادداشت تصمیم معتبر نیست؛ یادداشت اختیاری باید بین ۳ تا ۵۰۰ نویسه باشد. در صورت تغییر پیام، آن را بازخوانی کنید.")
				} else {
					problem(w, 422, "تنظیمات، متغیرهای متن، روزها و محدودهٔ زمان را بررسی کنید.")
				}
			case errors.Is(e, notifications.Conflict):
				if strings.Contains(pattern, "/approvals") {
					problem(w, 409, "پیام یا گیرندگان تغییر کرده‌اند، قبلاً دربارهٔ آن تصمیم گرفته شده یا مهلت پیام گذشته است. انتخاب‌های محلی حفظ شده‌اند؛ پیام را بازخوانی کنید.")
				} else {
					problem(w, 409, "اطلاعات تغییر کرده است؛ ورودی شما حفظ شده، ابتدا نسخهٔ تازه را بخوانید.")
				}
			default:
				internal(w, e)
			}
		})
	}
	root := "/api/centers/{center}/notifications"
	handle("GET "+root+"/push", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		v, e := s.PushStatus(r.Context(), h, r.PathValue("center"), r.URL.Query().Get("endpoint"))
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("POST "+root+"/push", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		var p notifications.PushSubscription
		if !decodeRecord(w, r, &p) {
			return notifications.Invalid
		}
		if e := s.SubscribePush(r.Context(), h, r.PathValue("center"), p, r.UserAgent()); e != nil {
			return e
		}
		w.WriteHeader(204)
		return nil
	})
	handle("DELETE "+root+"/push", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		var p struct {
			Endpoint string `json:"endpoint"`
		}
		if !decodeRecord(w, r, &p) {
			return notifications.Invalid
		}
		if e := s.UnsubscribePush(r.Context(), h, r.PathValue("center"), p.Endpoint); e != nil {
			return e
		}
		w.WriteHeader(204)
		return nil
	})
	handle("GET "+root+"/rules", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		v, e := s.Rules(r.Context(), h, r.PathValue("center"))
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("PUT "+root+"/rules/{kind}", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		var p notifications.Change
		if !decodeRecord(w, r, &p) {
			return notifications.Invalid
		}
		v, e := s.Save(r.Context(), h, r.PathValue("center"), r.PathValue("kind"), p)
		if e == nil {
			output(w, 200, map[string]int{"revision": v})
		}
		return e
	})
	handle("POST "+root+"/rules/{kind}/preview", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		var p notifications.Config
		if !decodeRecord(w, r, &p) {
			return notifications.Invalid
		}
		v, e := s.Preview(r.Context(), h, r.PathValue("center"), r.PathValue("kind"), p)
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("GET "+root+"/rules/{kind}/history", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		v, e := s.History(r.Context(), h, r.PathValue("center"), r.PathValue("kind"))
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	for _, path := range []string{"inbox", "deliveries"} {
		admin := path == "deliveries"
		handle("GET "+root+"/"+path, func(w http.ResponseWriter, r *http.Request, h []byte) error {
			q := r.URL.Query()
			page, _ := strconv.Atoi(q.Get("page"))
			if page == 0 {
				page = 1
			}
			v, e := s.List(r.Context(), h, r.PathValue("center"), admin, page, q.Get("kind"), q.Get("state"), q.Get("channel"))
			if e == nil {
				output(w, 200, v)
			}
			return e
		})
	}
	handle("POST "+root+"/inbox/{id}/read", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		e := s.Read(r.Context(), h, r.PathValue("center"), r.PathValue("id"))
		if e == nil {
			w.WriteHeader(204)
		}
		return e
	})
	handle("POST "+root+"/deliveries/{id}", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		var p notifications.Action
		if !decodeRecord(w, r, &p) {
			return notifications.Invalid
		}
		e := s.Action(r.Context(), h, r.PathValue("center"), r.PathValue("id"), p)
		if e == nil {
			w.WriteHeader(204)
		}
		return e
	})
	handle("GET "+root+"/approvals", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		page, _ := strconv.Atoi(r.URL.Query().Get("page"))
		if page == 0 {
			page = 1
		}
		v, e := s.Approvals(r.Context(), h, r.PathValue("center"), page)
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("GET "+root+"/approvals/{id}", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		v, e := s.Approval(r.Context(), h, r.PathValue("center"), r.PathValue("id"))
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("POST "+root+"/approvals/{id}", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		var p notifications.ApprovalDecision
		if !decodeRecordLimit(w, r, &p, 1<<20) {
			return notifications.Invalid
		}
		e := s.DecideApproval(r.Context(), h, r.PathValue("center"), r.PathValue("id"), p)
		if e == nil {
			output(w, 200, map[string]bool{"ok": true})
		}
		return e
	})
	return mux
}
