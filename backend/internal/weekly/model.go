// Package weekly owns unpublished weekly plans pinned to a bell-pattern snapshot.
package weekly

import (
	"arezo/internal/timetable"
	"context"
	"errors"
	"regexp"
	"sort"
	"strings"
)

var Invalid = errors.New("invalid weekly plan")
var Missing = errors.New("weekly plan missing")
var Conflict = errors.New("weekly plan changed")

type RuleError struct{ Message string }

func (e RuleError) Error() string { return e.Message }

type Entry struct {
	ID            string   `json:"id"`
	ClassID       string   `json:"classId"`
	OfferingID    string   `json:"offeringId"`
	SlotIDs       []string `json:"slotIds"`
	SpaceID       string   `json:"spaceId"`
	InstructorIDs []string `json:"instructorIds"`
	LessonKind    string   `json:"lessonKind"`
	Note          string   `json:"note"`
}
type Goal struct {
	OfferingID string `json:"offeringId"`
	Minutes    int    `json:"minutes"`
}
type Input struct {
	YearID    string   `json:"yearId"`
	PatternID string   `json:"patternId"`
	Title     string   `json:"title"`
	ClassIDs  []string `json:"classIds"`
	Entries   []Entry  `json:"entries"`
	Goals     []Goal   `json:"goals"`
	Active    bool     `json:"active"`
}
type Record struct {
	preferences instructorPreferences
	Input
	ID       string           `json:"id"`
	Revision int              `json:"revision"`
	Pattern  timetable.Record `json:"pattern"`
}
type Choice struct {
	ID               string `json:"id"`
	Title            string `json:"title"`
	Detail           string `json:"detail"`
	Active           bool   `json:"active"`
	ClassID          string `json:"classId"`
	SpaceID          string `json:"spaceId"`
	SpaceTitle       string `json:"spaceTitle"`
	TheoryMinutes    int    `json:"theoryMinutes"`
	PracticalMinutes int    `json:"practicalMinutes"`
}
type Issue struct {
	EntryID string `json:"entryId"`
	OtherID string `json:"otherId"`
	Code    string `json:"code"`
	Message string `json:"message"`
}
type Progress struct {
	OfferingID      string `json:"offeringId"`
	Title           string `json:"title"`
	ClassID         string `json:"classId"`
	ClassTitle      string `json:"classTitle"`
	WeeklyMinutes   int    `json:"weeklyMinutes"`
	GoalMinutes     int    `json:"goalMinutes"`
	ApprovedMinutes int    `json:"approvedMinutes"`
}
type Report struct {
	Feasible  bool       `json:"feasible"`
	Blockers  []Issue    `json:"blockers"`
	Warnings  []Issue    `json:"warnings"`
	Progress  []Progress `json:"progress"`
	CheckedAt string     `json:"checkedAt"`
}
type Detail struct {
	Record      Record   `json:"record"`
	Report      Report   `json:"report"`
	Classes     []Choice `json:"classes"`
	Offerings   []Choice `json:"offerings"`
	Spaces      []Choice `json:"spaces"`
	Instructors []Choice `json:"instructors"`
}
type Command struct {
	RequestID        string `json:"requestId"`
	ExpectedRevision int    `json:"expectedRevision"`
	Reason           string `json:"reason"`
	Value            Input  `json:"value"`
}
type Query struct {
	YearID, PatternID, PeriodID, ClassID, OfferingID, Search string
	Page                                                     int
}
type Page[T any] struct {
	Items    []T `json:"items"`
	Total    int `json:"total"`
	Page     int `json:"page"`
	PageSize int `json:"pageSize"`
}
type Event struct {
	ID        int64   `json:"id"`
	Actor     string  `json:"actor"`
	Reason    string  `json:"reason"`
	Action    string  `json:"action"`
	CreatedAt string  `json:"createdAt"`
	Before    *Record `json:"before"`
	After     *Record `json:"after"`
}
type Repository interface {
	GoalSuggestions(context.Context, []byte, string, GoalQuery) (GoalSuggestions, error)
	Replan(context.Context, []byte, string, ReplanQuery) (Replans, error)
	Suggest(context.Context, []byte, string, SuggestionQuery) (TimeSuggestions, error)
	Preview(context.Context, []byte, string, string, PreviewQuery) (OccurrencePreview, error)
	List(context.Context, []byte, string, Query) (Page[Record], error)
	Read(context.Context, []byte, string, string) (Detail, error)
	Save(context.Context, []byte, string, string, Command) (Detail, error)
	Check(context.Context, []byte, string, string, Input) (Detail, error)
	Pattern(context.Context, []byte, string, string) (timetable.Record, error)
	Options(context.Context, []byte, string, string, Query) (Page[Choice], error)
	History(context.Context, []byte, string, string, int) (Page[Event], error)
}
type Service struct{ Repository Repository }

var uuid = regexp.MustCompile(`^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`)

func validIDs(ids []string, max int) bool {
	if len(ids) > max {
		return false
	}
	seen := map[string]bool{}
	for _, id := range ids {
		if !uuid.MatchString(id) || seen[id] {
			return false
		}
		seen[id] = true
	}
	return true
}
func validate(v *Input) error {
	v.Title = strings.TrimSpace(v.Title)
	if !uuid.MatchString(v.YearID) || !uuid.MatchString(v.PatternID) || v.Title == "" || len(v.Title) > 500 || len(v.ClassIDs) < 1 || !validIDs(v.ClassIDs, 100) || len(v.Entries) > 500 || len(v.Goals) > 500 {
		return Invalid
	}
	classes := map[string]bool{}
	for _, id := range v.ClassIDs {
		classes[id] = true
	}
	entries := map[string]bool{}
	for _, e := range v.Entries {
		if !uuid.MatchString(e.ID) || entries[e.ID] || !classes[e.ClassID] || !uuid.MatchString(e.OfferingID) || !uuid.MatchString(e.SpaceID) || len(e.SlotIDs) < 1 || !validIDs(e.SlotIDs, 32) || len(e.InstructorIDs) < 1 || !validIDs(e.InstructorIDs, 20) || (e.LessonKind != "theory" && e.LessonKind != "practical") || len(e.Note) > 3000 {
			return Invalid
		}
		entries[e.ID] = true
	}
	goals := map[string]bool{}
	for _, g := range v.Goals {
		if !uuid.MatchString(g.OfferingID) || goals[g.OfferingID] || g.Minutes < 1 || g.Minutes > 10080 {
			return Invalid
		}
		goals[g.OfferingID] = true
	}
	return nil
}

// Window spans consecutive teaching bells of the same shift/day. Explicit breaks
// may intervene; unconfigured gaps and skipped teaching bells are not merged.
type Window struct {
	Day, Start, End, Minutes int
	ShiftID                  string
}

func Resolve(pattern timetable.Record, ids []string) (Window, error) {
	var w Window
	selected := map[string]bool{}
	for _, id := range ids {
		selected[id] = true
	}
	items := []timetable.Slot{}
	for _, s := range pattern.Slots {
		if selected[s.ID] {
			if s.Kind != "teaching" {
				return w, RuleError{"استراحت قابل تخصیص به درس نیست."}
			}
			items = append(items, s)
		}
	}
	if len(items) != len(ids) || len(items) == 0 {
		return w, Invalid
	}
	sort.Slice(items, func(i, j int) bool { return items[i].StartMinute < items[j].StartMinute })
	w = Window{Day: items[0].Weekday, Start: items[0].StartMinute, End: items[len(items)-1].EndMinute, ShiftID: items[0].ShiftID}
	for _, s := range items {
		if s.Weekday != w.Day || s.ShiftID != w.ShiftID {
			return w, RuleError{"زنگ‌های یک جلسه باید در یک روز و شیفت باشند."}
		}
		w.Minutes += s.EndMinute - s.StartMinute
	}
	all := []timetable.Slot{}
	for _, s := range pattern.Slots {
		if s.Weekday == w.Day && s.ShiftID == w.ShiftID && s.StartMinute >= w.Start && s.EndMinute <= w.End {
			all = append(all, s)
		}
	}
	sort.Slice(all, func(i, j int) bool { return all[i].StartMinute < all[j].StartMinute })
	cursor := w.Start
	for _, s := range all {
		if s.StartMinute != cursor || s.Kind == "teaching" && !selected[s.ID] {
			return w, RuleError{"جلسهٔ چندزنگی باید پیوسته باشد؛ زنگ تدریس یا فاصلهٔ تعریف‌نشده را رد نکنید."}
		}
		cursor = s.EndMinute
	}
	if cursor != w.End {
		return w, Invalid
	}
	return w, nil
}
func normalize(q Query) Query {
	if q.Page < 1 {
		q.Page = 1
	}
	if q.Page > 100000 {
		q.Page = 100000
	}
	q.Search = strings.NewReplacer("ي", "ی", "ك", "ک").Replace(strings.TrimSpace(q.Search))
	return q
}
func (s Service) List(ctx context.Context, h []byte, c string, q Query) (Page[Record], error) {
	q = normalize(q)
	if !uuid.MatchString(q.YearID) || len(q.Search) > 200 {
		return Page[Record]{}, Invalid
	}
	return s.Repository.List(ctx, h, c, q)
}
func (s Service) Read(ctx context.Context, h []byte, c, id string) (Detail, error) {
	if !uuid.MatchString(id) {
		return Detail{}, Invalid
	}
	return s.Repository.Read(ctx, h, c, id)
}
func (s Service) Save(ctx context.Context, h []byte, c, id string, cmd Command) (Detail, error) {
	cmd.Reason = strings.TrimSpace(cmd.Reason)
	if !uuid.MatchString(cmd.RequestID) || id != "" && !uuid.MatchString(id) || cmd.ExpectedRevision < 0 || id == "" && cmd.ExpectedRevision != 0 || cmd.Reason == "" || len(cmd.Reason) > 3000 {
		return Detail{}, Invalid
	}
	if e := validate(&cmd.Value); e != nil {
		return Detail{}, e
	}
	return s.Repository.Save(ctx, h, c, id, cmd)
}
func (s Service) Check(ctx context.Context, h []byte, c, id string, v Input) (Detail, error) {
	if id != "" && !uuid.MatchString(id) {
		return Detail{}, Invalid
	}
	if e := validate(&v); e != nil {
		return Detail{}, e
	}
	return s.Repository.Check(ctx, h, c, id, v)
}
func (s Service) Pattern(ctx context.Context, h []byte, c, id string) (timetable.Record, error) {
	if !uuid.MatchString(id) {
		return timetable.Record{}, Invalid
	}
	return s.Repository.Pattern(ctx, h, c, id)
}
func (s Service) Options(ctx context.Context, h []byte, c, kind string, q Query) (Page[Choice], error) {
	q = normalize(q)
	if len(q.Search) > 200 || q.YearID != "" && !uuid.MatchString(q.YearID) || q.PeriodID != "" && !uuid.MatchString(q.PeriodID) || q.PatternID != "" && !uuid.MatchString(q.PatternID) || q.ClassID != "" && !uuid.MatchString(q.ClassID) || q.OfferingID != "" && !uuid.MatchString(q.OfferingID) || kind != "years" && !uuid.MatchString(q.YearID) {
		return Page[Choice]{}, Invalid
	}
	switch kind {
	case "years", "patterns", "classes", "offerings", "spaces", "instructors":
	default:
		return Page[Choice]{}, Invalid
	}
	return s.Repository.Options(ctx, h, c, kind, q)
}
func (s Service) History(ctx context.Context, h []byte, c, id string, p int) (Page[Event], error) {
	if !uuid.MatchString(id) {
		return Page[Event]{}, Invalid
	}
	q := normalize(Query{Page: p})
	return s.Repository.History(ctx, h, c, id, q.Page)
}
