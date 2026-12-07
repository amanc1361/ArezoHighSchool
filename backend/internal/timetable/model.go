// Package timetable owns versioned weekly bell patterns. It never reserves resources.
package timetable

import (
	"context"
	"errors"
	"fmt"
	"regexp"
	"sort"
	"strings"
	"time"
)

var Invalid = errors.New("invalid bell pattern")
var Missing = errors.New("bell pattern missing")
var Conflict = errors.New("bell pattern changed")

type RuleError struct{ Message string }

func (e RuleError) Error() string { return e.Message }

type Shift struct {
	ID    string `json:"id"`
	Title string `json:"title"`
}
type Slot struct {
	ID          string `json:"id"`
	ShiftID     string `json:"shiftId"`
	Weekday     int    `json:"weekday"`
	Title       string `json:"title"`
	Kind        string `json:"kind"`
	StartMinute int    `json:"startMinute"`
	EndMinute   int    `json:"endMinute"`
}
type Input struct {
	YearID   string  `json:"yearId"`
	PeriodID string  `json:"periodId"`
	Title    string  `json:"title"`
	StartsOn string  `json:"startsOn"`
	EndsOn   string  `json:"endsOn"`
	Active   bool    `json:"active"`
	Shifts   []Shift `json:"shifts"`
	Slots    []Slot  `json:"slots"`
}
type Record struct {
	PeriodTitle string `json:"periodTitle"`
	Input
	ID       string `json:"id"`
	Revision int    `json:"revision"`
}
type Command struct {
	RequestID        string `json:"requestId"`
	ExpectedRevision int    `json:"expectedRevision"`
	Reason           string `json:"reason"`
	Value            Input  `json:"value"`
}
type Query struct {
	YearID, Search string
	Page           int
}
type Page[T any] struct {
	Items    []T `json:"items"`
	Total    int `json:"total"`
	Page     int `json:"page"`
	PageSize int `json:"pageSize"`
}
type Choice struct {
	UnitMinutes int    `json:"unitMinutes"`
	ID          string `json:"id"`
	Title       string `json:"title"`
	Active      bool   `json:"active"`
	StartsOn    string `json:"startsOn"`
	EndsOn      string `json:"endsOn"`
	Timezone    string `json:"timezone"`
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
	List(context.Context, []byte, string, Query) (Page[Record], error)
	Read(context.Context, []byte, string, string) (Record, error)
	Save(context.Context, []byte, string, string, Command) (Record, error)
	Options(context.Context, []byte, string, string, Query) (Page[Choice], error)
	History(context.Context, []byte, string, string, int) (Page[Event], error)
}
type Service struct{ Repository Repository }

var uuid = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)

func date(v string) bool { _, e := time.Parse("2006-01-02", v); return e == nil }
func page(p int) int {
	if p < 1 {
		return 1
	}
	if p > 100000 {
		return 100000
	}
	return p
}
func normalize(q Query) Query {
	q.Page = page(q.Page)
	q.Search = strings.NewReplacer("ي", "ی", "ك", "ک").Replace(strings.TrimSpace(q.Search))
	return q
}

// Validate is shared by persistence and tests; slots are real minute intervals,
// independent of the academic-hour conversion. Weekday follows Go (Sunday=0).
func Validate(v *Input) error {
	v.Title = strings.TrimSpace(v.Title)
	if !uuid.MatchString(v.YearID) || !uuid.MatchString(v.PeriodID) || v.Title == "" || len(v.Title) > 500 || !date(v.StartsOn) || !date(v.EndsOn) || v.StartsOn > v.EndsOn || len(v.Shifts) < 1 || len(v.Shifts) > 12 || len(v.Slots) < 1 || len(v.Slots) > 500 {
		return Invalid
	}
	shifts := map[string]bool{}
	ids := map[string]bool{}
	titles := map[string]bool{}
	for i := range v.Shifts {
		s := &v.Shifts[i]
		s.Title = strings.TrimSpace(s.Title)
		if !uuid.MatchString(s.ID) || shifts[s.ID] || s.Title == "" || len(s.Title) > 200 || titles[s.Title] {
			return RuleError{"عنوان و شناسهٔ شیفت‌ها باید معتبر و بدون تکرار باشند."}
		}
		shifts[s.ID] = true
		titles[s.Title] = true
	}
	groups := map[string][]Slot{}
	for i := range v.Slots {
		s := &v.Slots[i]
		s.Title = strings.TrimSpace(s.Title)
		if !uuid.MatchString(s.ID) || ids[s.ID] || !shifts[s.ShiftID] || s.Weekday < 0 || s.Weekday > 6 || s.Title == "" || len(s.Title) > 200 || (s.Kind != "teaching" && s.Kind != "break") || s.StartMinute < 0 || s.StartMinute >= s.EndMinute || s.EndMinute > 1440 {
			return Invalid
		}
		ids[s.ID] = true
		k := fmt.Sprintf("%s/%d", s.ShiftID, s.Weekday)
		groups[k] = append(groups[k], *s)
	}
	for _, slots := range groups {
		sort.Slice(slots, func(i, j int) bool { return slots[i].StartMinute < slots[j].StartMinute })
		hasTeaching := false
		names := map[string]bool{}
		for i, s := range slots {
			if s.Kind == "teaching" {
				hasTeaching = true
			}
			if names[s.Title] {
				return RuleError{"عنوان زنگ‌ها در هر روز و شیفت نباید تکراری باشد."}
			}
			names[s.Title] = true
			if i > 0 && slots[i-1].EndMinute > s.StartMinute {
				return RuleError{"زنگ و استراحت در یک روز و شیفت نباید هم‌پوشانی داشته باشند."}
			}
		}
		if !hasTeaching {
			return RuleError{"هر روز کاریِ شیفت باید حداقل یک زنگ تدریس داشته باشد."}
		}
	}
	for id := range shifts {
		used := false
		for _, s := range v.Slots {
			if s.ShiftID == id {
				used = true
				break
			}
		}
		if !used {
			return RuleError{"برای هر شیفت حداقل یک روز و زنگ تدریس تعریف کنید."}
		}
	}
	return nil
}
func (s Service) List(ctx context.Context, h []byte, c string, q Query) (Page[Record], error) {
	q = normalize(q)
	if !uuid.MatchString(q.YearID) || len(q.Search) > 200 {
		return Page[Record]{}, Invalid
	}
	return s.Repository.List(ctx, h, c, q)
}
func (s Service) Read(ctx context.Context, h []byte, c, id string) (Record, error) {
	if !uuid.MatchString(id) {
		return Record{}, Invalid
	}
	return s.Repository.Read(ctx, h, c, id)
}
func (s Service) Save(ctx context.Context, h []byte, c, id string, cmd Command) (Record, error) {
	cmd.Value.Shifts = append([]Shift(nil), cmd.Value.Shifts...)
	cmd.Value.Slots = append([]Slot(nil), cmd.Value.Slots...)
	cmd.Reason = strings.TrimSpace(cmd.Reason)
	if !uuid.MatchString(cmd.RequestID) || id != "" && !uuid.MatchString(id) || cmd.ExpectedRevision < 0 || id == "" && cmd.ExpectedRevision != 0 || cmd.Reason == "" || len(cmd.Reason) > 3000 {
		return Record{}, Invalid
	}
	if e := Validate(&cmd.Value); e != nil {
		return Record{}, e
	}
	return s.Repository.Save(ctx, h, c, id, cmd)
}
func (s Service) Options(ctx context.Context, h []byte, c, kind string, q Query) (Page[Choice], error) {
	q = normalize(q)
	if kind != "years" && kind != "periods" || len(q.Search) > 200 || q.YearID != "" && !uuid.MatchString(q.YearID) || kind == "periods" && q.YearID == "" {
		return Page[Choice]{}, Invalid
	}
	return s.Repository.Options(ctx, h, c, kind, q)
}
func (s Service) History(ctx context.Context, h []byte, c, id string, p int) (Page[Event], error) {
	if !uuid.MatchString(id) {
		return Page[Event]{}, Invalid
	}
	return s.Repository.History(ctx, h, c, id, page(p))
}
