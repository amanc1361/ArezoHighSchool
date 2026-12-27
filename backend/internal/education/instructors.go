package education

import (
	"context"
	"sort"
	"time"
)

// Weekday 0 is Saturday. Minutes are wall-clock minutes in the center timezone.
// Each interval is half-open, so adjacent slots may touch without overlapping.
type TimeRange struct {
	Start int `json:"start"`
	End   int `json:"end"`
}
type WeeklyRange struct {
	Day int `json:"day"`
	TimeRange
}
type AvailabilityException struct {
	Date   string      `json:"date"`
	Reason string      `json:"reason"`
	Ranges []TimeRange `json:"ranges"`
}
type Instructor struct {
	ID            string                  `json:"id"`
	Username      string                  `json:"username"`
	Name          string                  `json:"name"`
	YearID        string                  `json:"yearId"`
	Revision      int                     `json:"revision"`
	DailyMinutes  int                     `json:"dailyMinutes"`
	WeeklyMinutes int                     `json:"weeklyMinutes"`
	Courses       []Catalog               `json:"courses"`
	Availability  []WeeklyRange           `json:"availability"`
	Exceptions    []AvailabilityException `json:"exceptions"`
	Timezone      string                  `json:"timezone"`
	Submission    *AvailabilitySubmission `json:"submission,omitempty"`
}
type InstructorInput struct {
	YearID        string                  `json:"yearId"`
	DailyMinutes  int                     `json:"dailyMinutes"`
	WeeklyMinutes int                     `json:"weeklyMinutes"`
	CourseIDs     []string                `json:"courseIds"`
	Availability  []WeeklyRange           `json:"availability"`
	Exceptions    []AvailabilityException `json:"exceptions"`
}
type InstructorSummary struct {
	ID                      string `json:"id"`
	Deleted                 bool   `json:"deleted"`
	Username                string `json:"username"`
	Name                    string `json:"name"`
	Revision                int    `json:"revision"`
	CourseCount             int    `json:"courseCount"`
	WeeklyMinutes           int    `json:"weeklyMinutes"`
	AvailabilityMinutes     int    `json:"availabilityMinutes"`
	AvailabilityNeedsReview bool   `json:"availabilityNeedsReview"`
}
type InstructorRepository interface {
	OwnAvailability(context.Context, []byte, string) ([]AvailabilityYear, error)
	SaveOwnAvailability(context.Context, []byte, string, Command[AvailabilityInput]) (AvailabilitySubmission, error)
	InstructorPreferences(context.Context, []byte, string, string, string) (InstructorPreferences, error)
	SaveInstructorPreferences(context.Context, []byte, string, string, Command[InstructorPreferencesInput]) (InstructorPreferences, error)
	Instructors(context.Context, []byte, string, Query) (Page[InstructorSummary], error)
	Instructor(context.Context, []byte, string, string, string) (Instructor, error)
	SaveInstructor(context.Context, []byte, string, string, Command[InstructorInput]) (Instructor, error)
}
type InstructorService struct{ Repository InstructorRepository }

func (s InstructorService) List(ctx context.Context, h []byte, c string, q Query) (Page[InstructorSummary], error) {
	if !uuid.MatchString(q.YearID) {
		return Page[InstructorSummary]{}, Invalid
	}
	return s.Repository.Instructors(ctx, h, c, query(q))
}
func (s InstructorService) Read(ctx context.Context, h []byte, c, user, year string) (Instructor, error) {
	if user == "" || len(user) > 200 || !uuid.MatchString(year) {
		return Instructor{}, Invalid
	}
	return s.Repository.Instructor(ctx, h, c, user, year)
}
func validRanges(ranges []TimeRange) bool {
	sorted := append([]TimeRange{}, ranges...)
	sort.Slice(sorted, func(i, j int) bool { return sorted[i].Start < sorted[j].Start })
	for i, r := range sorted {
		if r.Start < 0 || r.End > 1440 || r.End <= r.Start || (i > 0 && sorted[i-1].End > r.Start) {
			return false
		}
	}
	return true
}
func validWeeklyRanges(weekly []WeeklyRange) bool {
	if len(weekly) > 70 {
		return false
	}
	days := [7][]TimeRange{}
	for _, r := range weekly {
		if r.Day < 0 || r.Day > 6 {
			return false
		}
		days[r.Day] = append(days[r.Day], r.TimeRange)
	}
	for _, ranges := range days {
		if !validRanges(ranges) {
			return false
		}
	}
	return true
}
func ValidateInstructor(v InstructorInput) bool {
	if !uuid.MatchString(v.YearID) || v.DailyMinutes < 1 || v.DailyMinutes > 1440 || v.WeeklyMinutes < v.DailyMinutes || v.WeeklyMinutes > 10080 || len(v.CourseIDs) == 0 || len(v.CourseIDs) > 200 || len(v.Availability) == 0 || !validWeeklyRanges(v.Availability) || len(v.Exceptions) > 366 {
		return false
	}
	seen := map[string]bool{}
	for _, id := range v.CourseIDs {
		if !uuid.MatchString(id) || seen[id] {
			return false
		}
		seen[id] = true
	}
	seen = map[string]bool{}
	for _, e := range v.Exceptions {
		if _, err := time.Parse("2006-01-02", e.Date); err != nil || seen[e.Date] || len(e.Reason) > 1000 || len(e.Ranges) > 10 || !validRanges(e.Ranges) {
			return false
		}
		seen[e.Date] = true
	}
	return true
}
func (s InstructorService) Save(ctx context.Context, h []byte, c, user string, cmd Command[InstructorInput]) (Instructor, error) {
	if user == "" || len(user) > 200 || !uuid.MatchString(cmd.RequestID) || cmd.ExpectedRevision < 0 || !ValidateInstructor(cmd.Value) {
		return Instructor{}, Invalid
	}
	return s.Repository.SaveInstructor(ctx, h, c, user, cmd)
}

// AvailabilityOn replaces the weekly pattern entirely on an exception date.
func AvailabilityOn(day time.Time, weekly []WeeklyRange, exceptions []AvailabilityException) []TimeRange {
	date := day.Format("2006-01-02")
	for _, e := range exceptions {
		if e.Date == date {
			return append([]TimeRange{}, e.Ranges...)
		}
	}
	out := []TimeRange{}
	weekday := (int(day.Weekday()) + 1) % 7
	for _, r := range weekly {
		if r.Day == weekday {
			out = append(out, r.TimeRange)
		}
	}
	return out
}
