package httpapi

import (
	"arezo/internal/education"
	"net/http"
	"strconv"
)

func planningHandlers(handle func(string, func(http.ResponseWriter, *http.Request, []byte) error), s education.PlanningService) {
	root := "/api/centers/{center}/education/"
	query := func(r *http.Request) education.Query {
		page, _ := strconv.Atoi(r.URL.Query().Get("page"))
		return education.Query{Page: page, Search: r.URL.Query().Get("q"), ID: r.URL.Query().Get("id"), Kind: r.URL.Query().Get("kind"), YearID: r.URL.Query().Get("yearId")}
	}
	handle("GET "+root+"resource-definitions", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		v, e := s.Definitions(r.Context(), h, r.PathValue("center"), query(r))
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("GET "+root+"spaces", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		v, e := s.Spaces(r.Context(), h, r.PathValue("center"), query(r))
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("GET "+root+"spaces/{id}", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		v, e := s.Space(r.Context(), h, r.PathValue("center"), r.PathValue("id"))
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("GET "+root+"classes", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		v, e := s.Classes(r.Context(), h, r.PathValue("center"), query(r))
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("GET "+root+"offerings", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		v, e := s.Offerings(r.Context(), h, r.PathValue("center"), query(r))
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("GET "+root+"offerings/{id}", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		v, e := s.Offering(r.Context(), h, r.PathValue("center"), r.PathValue("id"))
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("GET "+root+"planning-options", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		v, e := s.Options(r.Context(), h, r.PathValue("center"), education.PlanningQuery{Query: query(r), CourseID: r.URL.Query().Get("courseId")})
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("POST "+root+"space-check", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		var need education.SpaceNeed
		if !decodeRecord(w, r, &need) {
			return education.Invalid
		}
		v, e := s.CheckSpaces(r.Context(), h, r.PathValue("center"), query(r), need)
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	definition := func(w http.ResponseWriter, r *http.Request, h []byte) error {
		var cmd education.Command[education.ResourceDefinition]
		if !decodeRecord(w, r, &cmd) {
			return education.Invalid
		}
		v, e := s.SaveDefinition(r.Context(), h, r.PathValue("center"), r.PathValue("id"), cmd)
		if e == nil {
			output(w, 200, v)
		}
		return e
	}
	space := func(w http.ResponseWriter, r *http.Request, h []byte) error {
		var cmd education.Command[education.SpaceRecord]
		if !decodeRecord(w, r, &cmd) {
			return education.Invalid
		}
		v, e := s.SaveSpace(r.Context(), h, r.PathValue("center"), r.PathValue("id"), cmd)
		if e == nil {
			output(w, 200, v)
		}
		return e
	}
	class := func(w http.ResponseWriter, r *http.Request, h []byte) error {
		var cmd education.Command[education.ClassRecord]
		if !decodeRecord(w, r, &cmd) {
			return education.Invalid
		}
		v, e := s.SaveClass(r.Context(), h, r.PathValue("center"), r.PathValue("id"), cmd)
		if e == nil {
			output(w, 200, v)
		}
		return e
	}
	offering := func(w http.ResponseWriter, r *http.Request, h []byte) error {
		var cmd education.Command[education.Offering]
		if !decodeRecord(w, r, &cmd) {
			return education.Invalid
		}
		v, e := s.SaveOffering(r.Context(), h, r.PathValue("center"), r.PathValue("id"), cmd)
		if e == nil {
			output(w, 200, v)
		}
		return e
	}
	for _, route := range []struct {
		path string
		run  func(http.ResponseWriter, *http.Request, []byte) error
	}{{"resource-definitions", definition}, {"spaces", space}, {"classes", class}, {"offerings", offering}} {
		handle("POST "+root+route.path, route.run)
		handle("PUT "+root+route.path+"/{id}", route.run)
	}
}
