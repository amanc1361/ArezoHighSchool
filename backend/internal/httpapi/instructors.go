package httpapi

import (
	"arezo/internal/education"
	"net/http"
	"strconv"
)

// Mounted through the education handler so identity and error responses remain shared.
func instructorHandlers(handle func(string, func(http.ResponseWriter, *http.Request, []byte) error), s education.InstructorService) {
	const mine = "/api/centers/{center}/education/my-availability"
	handle("GET "+mine, func(w http.ResponseWriter, r *http.Request, h []byte) error {
		v, e := s.OwnAvailability(r.Context(), h, r.PathValue("center"))
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("PUT "+mine, func(w http.ResponseWriter, r *http.Request, h []byte) error {
		var cmd education.Command[education.AvailabilityInput]
		if !decodeRecord(w, r, &cmd) {
			return education.Invalid
		}
		v, e := s.SaveOwnAvailability(r.Context(), h, r.PathValue("center"), cmd)
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	root := "/api/centers/{center}/education/instructors"
	handle("GET "+root+"/{username}/preferences", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		v, e := s.Preferences(r.Context(), h, r.PathValue("center"), r.PathValue("username"), r.URL.Query().Get("yearId"))
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("PUT "+root+"/{username}/preferences", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		var cmd education.Command[education.InstructorPreferencesInput]
		if !decodeRecord(w, r, &cmd) {
			return education.Invalid
		}
		v, e := s.SavePreferences(r.Context(), h, r.PathValue("center"), r.PathValue("username"), cmd)
		if e == nil {
			output(w, 200, v)
		}
		return e
	})

	handle("GET "+root, func(w http.ResponseWriter, r *http.Request, h []byte) error {
		page, _ := strconv.Atoi(r.URL.Query().Get("page"))
		v, e := s.List(r.Context(), h, r.PathValue("center"), education.Query{YearID: r.URL.Query().Get("yearId"), Search: r.URL.Query().Get("q"), Page: page})
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("GET "+root+"/{username}", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		v, e := s.Read(r.Context(), h, r.PathValue("center"), r.PathValue("username"), r.URL.Query().Get("yearId"))
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
	handle("PUT "+root+"/{username}", func(w http.ResponseWriter, r *http.Request, h []byte) error {
		var cmd education.Command[education.InstructorInput]
		if !decodeRecord(w, r, &cmd) {
			return education.Invalid
		}
		v, e := s.Save(r.Context(), h, r.PathValue("center"), r.PathValue("username"), cmd)
		if e == nil {
			output(w, 200, v)
		}
		return e
	})
}
