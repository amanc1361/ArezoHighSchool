package httpapi

import (
	"arezo/internal/access"
	"arezo/internal/reports"
	"crypto/sha256"
	"errors"
	"net/http"
	"strconv"
)

func ReportRoutes(base http.Handler, s reports.Service) http.Handler {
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
				problem(w, 403, "اختیار مشاهدهٔ این گزارش یا محدودهٔ انتخاب‌شده را ندارید؛ دسترسی دوباره بررسی می‌شود.")
			case errors.Is(e, reports.Invalid):
				problem(w, 422, "بازهٔ گزارش باید حداکثر ۳۶۶ روز باشد؛ تاریخ، سال، کلاس، درس و وضعیت را بررسی کنید.")
			case errors.Is(e, reports.InsightsLimit):
				problem(w, 422, "دادهٔ نمودار بیش از ۵۰۰۰ نتیجه یا ۲۰۰ نقطه است؛ بازه یا سال را محدودتر کنید.")
			case errors.Is(e, reports.Limit):
				problem(w, 422, "خروجی بیش از ۵۰۰۰ ردیف است؛ بازه یا درس را محدودتر کنید.")
			default:
				internal(w, e)
			}
		})
	}
	n := func(r *http.Request, key string) int {
		value := r.URL.Query().Get(key)
		if value == "" {
			return 0
		}
		i, e := strconv.Atoi(value)
		if e != nil {
			return -1
		}
		return i
	}
	query := func(r *http.Request) reports.Query {
		q := r.URL.Query()
		return reports.Query{YearID: q.Get("yearId"), ClassID: q.Get("classId"), Search: q.Get("q"), StartsOn: q.Get("startsOn"), EndsOn: q.Get("endsOn"), OfferingID: q.Get("offeringId"), Module: n(r, "module"), Status: q.Get("status"), Page: n(r, "page"), Section: q.Get("section")}
	}
	root := "/api/centers/{center}/reports"
	handle("GET "+root+"/insights", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		q := r.URL.Query()
		v, e := s.Insights(r.Context(), h, r.PathValue("center"), reports.InsightQuery{Source: q.Get("source"), StartsOn: q.Get("startsOn"), EndsOn: q.Get("endsOn"), YearID: q.Get("yearId"), TrackID: q.Get("trackId"), ClassID: q.Get("classId"), Student: q.Get("student")})
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("GET "+root+"/context", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		v, e := s.Context(r.Context(), h, r.PathValue("center"))
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("GET "+root+"/students", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		v, e := s.Students(r.Context(), h, r.PathValue("center"), r.URL.Query().Get("q"), n(r, "page"))
		if e == nil {
			output(w, 200, v)
		}
		return e
	})

	overviewQuery := func(r *http.Request) reports.OverviewQuery {
		q := r.URL.Query()
		return reports.OverviewQuery{Module: n(r, "module"), StartsOn: q.Get("startsOn"), EndsOn: q.Get("endsOn"), YearID: q.Get("yearId"), ClassID: q.Get("classId"), OfferingID: q.Get("offeringId"), Search: q.Get("q"), Focus: q.Get("focus"), Order: q.Get("order"), Page: n(r, "page")}
	}
	for _, export := range []bool{false, true} {
		path := root + "/overview"
		if export {
			path += "/export"
		}
		handle("GET "+path, func(w http.ResponseWriter, r *http.Request, h []byte) error {
			v, e := s.Overview(r.Context(), h, r.PathValue("center"), overviewQuery(r), export)
			if e == nil {
				output(w, 200, v)
			}
			return e
		})
	}
	handle("GET "+root+"/overview/options", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		v, e := s.OverviewOptions(r.Context(), h, r.PathValue("center"), r.URL.Query().Get("kind"), overviewQuery(r))
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	for _, export := range []bool{false, true} {
		path := root + "/learning-overview"
		if export {
			path += "/export"
		}
		handle("GET "+path, func(w http.ResponseWriter, r *http.Request, h []byte) error {
			v, e := s.LearningOverview(r.Context(), h, r.PathValue("center"), overviewQuery(r), export)
			if e == nil {
				output(w, 200, v)
			}
			return e
		})
	}
	handle("GET "+root+"/learning-overview/options", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		v, e := s.LearningOverviewOptions(r.Context(), h, r.PathValue("center"), r.URL.Query().Get("kind"), overviewQuery(r))
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	for _, family := range []bool{false, true} {
		prefix := root + "/students/{student}"
		if family {
			prefix = root + "/family/{student}"
		}
		handle("GET "+prefix, func(w http.ResponseWriter, r *http.Request, h []byte) error {
			v, e := s.Authority(r.Context(), h, r.PathValue("center"), r.PathValue("student"), family)
			if e == nil {
				output(w, 200, v)
			}
			return e
		})
		handle("GET "+prefix+"/courses", func(w http.ResponseWriter, r *http.Request, h []byte) error {
			v, e := s.Courses(r.Context(), h, r.PathValue("center"), r.PathValue("student"), family, query(r), n(r, "page"))
			if e == nil {
				output(w, 200, v)
			}
			return e
		})
		handle("GET "+prefix+"/attendance", func(w http.ResponseWriter, r *http.Request, h []byte) error {
			v, e := s.Attendance(r.Context(), h, r.PathValue("center"), r.PathValue("student"), family, query(r))
			if e == nil {
				output(w, 200, v)
			}
			return e
		})
		handle("GET "+prefix+"/learning", func(w http.ResponseWriter, r *http.Request, h []byte) error {
			v, e := s.Learning(r.Context(), h, r.PathValue("center"), r.PathValue("student"), family, query(r))
			if e == nil {
				output(w, 200, v)
			}
			return e
		})
		handle("GET "+prefix+"/export", func(w http.ResponseWriter, r *http.Request, h []byte) error {
			v, e := s.Export(r.Context(), h, r.PathValue("center"), r.PathValue("student"), family, query(r))
			if e == nil {
				output(w, 200, v)
			}
			return e
		})
	}
	return mux
}
