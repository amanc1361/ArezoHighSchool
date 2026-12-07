package httpapi

import (
	"arezo/internal/access"
	"arezo/internal/enrollment"
	"crypto/sha256"
	"errors"
	"net/http"
	"strconv"
)

func EnrollmentRoutes(base http.Handler, s enrollment.Service) http.Handler {
	mux := http.NewServeMux()
	mux.Handle("/", base)
	handle := func(pattern string, run func(http.ResponseWriter, *http.Request, []byte) error) {
		mux.HandleFunc(pattern, func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Cache-Control", "private,no-store")
			cookie, e := r.Cookie(cookieName)
			if e != nil {
				problem(w, 401, "ابتدا وارد مرکز شوید.")
				return
			}
			h := sha256.Sum256([]byte(cookie.Value))
			e = run(w, r, h[:])
			var rule enrollment.RuleError
			switch {
			case e == nil:
				return
			case errors.Is(e, access.Denied):
				problem(w, 403, "اختیار مشاهده یا مدیریت ثبت‌نام را ندارید.")
			case errors.Is(e, enrollment.Invalid):
				problem(w, 422, "مشخصات، بازهٔ تاریخ و فعال بودن مراجع ثبت‌نام را بررسی کنید.")
			case errors.Is(e, enrollment.Missing):
				problem(w, 404, "پرونده یا مرجع آموزشی در این مرکز پیدا نشد؛ موارد حذف‌شده را هم بررسی کنید.")
			case errors.Is(e, enrollment.Conflict):
				problem(w, 409, "اطلاعات تغییر کرده است. صفحه را بازخوانی کنید.")
			case errors.As(e, &rule):
				problem(w, 422, rule.Message)
			default:
				internal(w, e)
			}
		})
	}
	root := "/api/centers/{center}/enrollment"
	query := func(r *http.Request) enrollment.Query {
		q := r.URL.Query()
		p, _ := strconv.Atoi(q.Get("page"))
		return enrollment.Query{YearID: q.Get("yearId"), Search: q.Get("q"), Page: p, Kind: q.Get("kind"), MembershipID: q.Get("membershipId"), ProfileID: q.Get("profileId")}
	}
	handle("GET "+root+"/years", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		q := query(r)
		q.ProfileID = r.URL.Query().Get("id")
		v, e := s.Years(r.Context(), h, r.PathValue("center"), q)
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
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
		var cmd enrollment.Command[enrollment.Profile]
		if !decodeRecord(w, r, &cmd) {
			return enrollment.Invalid
		}
		v, e := s.Save(r.Context(), h, r.PathValue("center"), r.PathValue("id"), cmd)
		if e == nil {
			output(w, 200, v)
		}
		return e
	}
	handle("POST "+root, save)
	handle("PUT "+root+"/{id}", save)
	handle("POST "+root+"/{id}/classes", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		var cmd enrollment.Command[enrollment.Placement]
		if !decodeRecord(w, r, &cmd) {
			return enrollment.Invalid
		}
		v, e := s.Place(r.Context(), h, r.PathValue("center"), r.PathValue("id"), cmd)
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("POST "+root+"/{id}/transfer", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		var cmd enrollment.Command[enrollment.Transfer]
		if !decodeRecord(w, r, &cmd) {
			return enrollment.Invalid
		}
		v, e := s.Transfer(r.Context(), h, r.PathValue("center"), r.PathValue("id"), cmd)
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("POST "+root+"/{id}/units", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		var cmd enrollment.Command[enrollment.Selection]
		if !decodeRecord(w, r, &cmd) {
			return enrollment.Invalid
		}
		v, e := s.Select(r.Context(), h, r.PathValue("center"), r.PathValue("id"), cmd)
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	return mux
}
