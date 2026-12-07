package httpapi

import (
	"arezo/internal/access"
	"arezo/internal/education"
	"crypto/sha256"
	"errors"
	"net/http"
	"strconv"
)

func EducationRoutes(base http.Handler, s education.Service, instructors education.InstructorService, planning education.PlanningService) http.Handler {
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
			hash := sha256.Sum256([]byte(cookie.Value))
			e = run(w, r, hash[:])
			var planningRule education.PlanningRuleError
			switch {
			case errors.As(e, &planningRule):
				problem(w, 422, planningRule.Message)
			case e == nil:
				return
			case errors.Is(e, access.Denied):
				problem(w, 403, "اختیار مدیریت یا مشاهدهٔ این بخش را ندارید.")
			case errors.Is(e, education.Invalid):
				problem(w, 422, "مشخصات، بازهٔ تاریخ، ساعت‌ها و فعال بودن مراجع آموزشی را بررسی کنید.")
			case errors.Is(e, education.Missing):
				problem(w, 404, "تعریف آموزشی در این مرکز پیدا نشد.")
			case errors.Is(e, education.Conflict):
				problem(w, 409, "اطلاعات تغییر کرده، کد تکراری است یا مقصد کپی آماده نیست. اطلاعات را بازخوانی کنید.")
			default:
				internal(w, e)
			}
		})
	}
	instructorHandlers(handle, instructors)
	planningHandlers(handle, planning)
	root := "/api/centers/{center}/education"
	query := func(r *http.Request) education.Query {
		n, _ := strconv.Atoi(r.URL.Query().Get("page"))
		return education.Query{Page: n, Search: r.URL.Query().Get("q"), Kind: r.URL.Query().Get("kind"), ParentID: r.URL.Query().Get("parentId"), ID: r.URL.Query().Get("id"), YearID: r.URL.Query().Get("yearId")}
	}
	handle("GET "+root+"/catalog", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		v, e := s.Catalog(r.Context(), h, r.PathValue("center"), query(r))
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("GET "+root+"/years", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		v, e := s.Years(r.Context(), h, r.PathValue("center"), query(r))
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("GET "+root+"/curriculum", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		v, e := s.Curriculum(r.Context(), h, r.PathValue("center"), query(r))
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	catalog := func(w http.ResponseWriter, r *http.Request, h []byte) error {
		var cmd education.Command[education.Catalog]
		if !decodeRecord(w, r, &cmd) {
			return education.Invalid
		}
		v, e := s.SaveCatalog(r.Context(), h, r.PathValue("center"), r.PathValue("id"), cmd)
		if e == nil {
			output(w, 200, v)
		}
		return e
	}
	year := func(w http.ResponseWriter, r *http.Request, h []byte) error {
		var cmd education.Command[education.Year]
		if !decodeRecord(w, r, &cmd) {
			return education.Invalid
		}
		v, e := s.SaveYear(r.Context(), h, r.PathValue("center"), r.PathValue("id"), cmd)
		if e == nil {
			output(w, 200, v)
		}
		return e
	}
	curriculum := func(w http.ResponseWriter, r *http.Request, h []byte) error {
		var cmd education.Command[education.Curriculum]
		if !decodeRecord(w, r, &cmd) {
			return education.Invalid
		}
		v, e := s.SaveCurriculum(r.Context(), h, r.PathValue("center"), r.PathValue("id"), cmd)
		if e == nil {
			output(w, 200, v)
		}
		return e
	}
	for _, v := range []struct {
		path string
		run  func(http.ResponseWriter, *http.Request, []byte) error
	}{{"catalog", catalog}, {"years", year}, {"curriculum", curriculum}} {
		handle("POST "+root+"/"+v.path, v.run)
		handle("PUT "+root+"/"+v.path+"/{id}", v.run)
	}
	handle("GET "+root+"/copy", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		v, e := s.PreviewCopy(r.Context(), h, r.PathValue("center"), r.URL.Query().Get("source"), r.URL.Query().Get("target"))
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("POST "+root+"/copy", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		var cmd education.CopyCommand
		if !decodeRecord(w, r, &cmd) {
			return education.Invalid
		}
		v, e := s.Copy(r.Context(), h, r.PathValue("center"), cmd)
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	return mux
}
