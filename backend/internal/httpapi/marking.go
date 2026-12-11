package httpapi

import (
	"arezo/internal/access"
	"arezo/internal/marking"
	"crypto/sha256"
	"errors"
	"mime"
	"net/http"
	"strconv"
)

func MarkingRoutes(base http.Handler, s marking.Store) http.Handler {
	mux := http.NewServeMux()
	mux.Handle("/", base)
	handle := func(route string, run func(http.ResponseWriter, *http.Request, []byte) error) {
		mux.HandleFunc(route, func(w http.ResponseWriter, r *http.Request) {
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
				return
			case errors.Is(e, access.Denied):
				problem(w, 403, "اختیار لازم برای این بخش از سنجش را ندارید.")
			case errors.Is(e, marking.Missing):
				problem(w, 404, "پاسخ‌برگ یا نتیجه در دسترس نیست.")
			case errors.Is(e, marking.Expired):
				problem(w, 410, "مهلت پیش‌نمایش بازتصحیح پایان یافته است؛ پیش‌نمایش تازه بسازید.")
			case errors.Is(e, marking.Conflict):
				problem(w, 409, "ارزیابی در پنجرهٔ دیگری تغییر کرده است؛ پیش‌نویس خود را نگه دارید و وضعیت ثبت‌شده را بازخوانی کنید.")
			case errors.Is(e, marking.Pending):
				problem(w, 422, "ارزیابی، بازبینی یا اعتراض باز و زمان مجاز انتشار نتیجه را بررسی کنید.")
			case errors.Is(e, marking.GroupComparisonLimit):
				problem(w, 422, "مقایسهٔ این برش تا ۲۰۰ گروه تاریخی و ۲۰۰ سؤال پشتیبانی می‌شود.")
			case errors.Is(e, marking.RubricLimit):
				problem(w, 422, "تعریف‌های روبریک این نسخهٔ سؤال از سقف ۱۰ تعریف بیشتر است؛ گزارش نیاز به بررسی داده دارد.")
			case errors.Is(e, marking.AnalysisLimit):
				problem(w, 422, "تحلیل این برش تا ۱۰۰۰ هنرجوی تحویل‌دهنده پشتیبانی می‌شود.")
			case errors.Is(e, marking.Invalid):
				problem(w, 422, "کلید، محدودهٔ بازتصحیح، معیارها و دلیل تغییر را بررسی کنید.")
			default:
				internal(w, e)
			}
		})
	}
	handle("GET /api/centers/{center}/participation/{exam}/result", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		v, e := s.SelectedResult(r.Context(), h, r.PathValue("center"), r.PathValue("exam"))
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	root := "/api/centers/{center}/marking"
	handle("GET "+root, func(w http.ResponseWriter, r *http.Request, h []byte) error {
		page, _ := strconv.Atoi(r.URL.Query().Get("page"))
		v, e := s.Queue(r.Context(), h, r.PathValue("center"), r.URL.Query().Get("exam"), page)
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
	handle("POST "+root+"/{id}/assess/{question}", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		var in marking.Assessment
		if !decodeExam(w, r, &in) {
			return marking.Invalid
		}
		v, e := s.Assess(r.Context(), h, r.PathValue("center"), r.PathValue("id"), r.PathValue("question"), in)
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("POST "+root+"/{id}/publish", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		var in marking.Publication
		if !decodeExam(w, r, &in) {
			return marking.Invalid
		}
		v, e := s.Publish(r.Context(), h, r.PathValue("center"), r.PathValue("id"), in)
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("GET "+root+"/{id}/files/{file}", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		typ, data, e := s.File(r.Context(), h, r.PathValue("center"), r.PathValue("id"), r.PathValue("file"))
		if e == nil {
			ext := map[string]string{"image/png": "png", "image/jpeg": "jpg", "application/pdf": "pdf"}[typ]
			w.Header().Set("Content-Type", typ)
			w.Header().Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": "answer." + ext}))
			w.Write(data)
		}
		return e
	})
	handle("GET "+root+"/{id}/images/{image}", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		typ, data, e := s.Image(r.Context(), h, r.PathValue("center"), r.PathValue("id"), r.PathValue("image"))
		if e == nil {
			w.Header().Set("Content-Type", typ)
			w.Write(data)
		}
		return e
	})
	handle("GET /api/centers/{center}/attempts/{id}/result", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		version, _ := strconv.Atoi(r.URL.Query().Get("version"))
		v, e := s.Candidate(r.Context(), h, r.PathValue("center"), r.PathValue("id"), version)
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	attachReviewRoutes(handle, s)
	attachRegradeRoutes(handle, s)
	attachAnalysisRoutes(handle, s)
	return mux
}
