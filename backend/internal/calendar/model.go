// Package calendar owns dated calendar constraints; it does not duplicate
// instructor availability or educational identity.
package calendar

import (
	"context"
	"errors"
	"regexp"
	"strings"
	"time"
)

var Invalid = errors.New("invalid calendar constraint")
var Missing = errors.New("calendar constraint missing")
var Conflict = errors.New("calendar constraint changed")

type RuleError struct{ Message string }

func (e RuleError) Error() string { return e.Message }

type Input struct {
	YearID      string `json:"yearId"`
	Title       string `json:"title"`
	Scope       string `json:"scope"`
	ResourceID  string `json:"resourceId"`
	StartsOn    string `json:"startsOn"`
	EndsOn      string `json:"endsOn"`
	StartMinute int    `json:"startMinute"`
	EndMinute   int    `json:"endMinute"`
	Reason      string `json:"reason"`
	Active      bool   `json:"active"`
}
type Record struct {
	Input
	ID            string `json:"id"`
	Revision      int    `json:"revision"`
	ResourceTitle string `json:"resourceTitle"`
}
type Command struct {
	RequestID        string `json:"requestId"`
	ExpectedRevision int    `json:"expectedRevision"`
	Value            Input  `json:"value"`
}
type Query struct {
	YearID, Search, Date, Scope string
	Page                        int
}
type Page[T any] struct {
	Items    []T `json:"items"`
	Total    int `json:"total"`
	Page     int `json:"page"`
	PageSize int `json:"pageSize"`
}
type Choice struct {
	StartsOn string `json:"startsOn"`
	EndsOn   string `json:"endsOn"`
	Timezone string `json:"timezone"`
	ID       string `json:"id"`
	Title    string `json:"title"`
	Detail   string `json:"detail"`
	Active   bool   `json:"active"`
}
type Event struct {
	ID        int64   `json:"id"`
	Actor     string  `json:"actor"`
	Reason    string  `json:"reason"`
	CreatedAt string  `json:"createdAt"`
	Before    *Record `json:"before"`
	After     *Record `json:"after"`
	Action    string  `json:"action"`
}
type Window struct {
	YearID        string   `json:"yearId"`
	Date          string   `json:"date"`
	StartMinute   int      `json:"startMinute"`
	EndMinute     int      `json:"endMinute"`
	SpaceID       string   `json:"spaceId"`
	InstructorIDs []string `json:"instructorIds"`
}
type Repository interface {
	List(context.Context, []byte, string, Query) (Page[Record], error)
	Save(context.Context, []byte, string, string, Command) (Record, error)
	Options(context.Context, []byte, string, string, Query) (Page[Choice], error)
	History(context.Context, []byte, string, string, int) (Page[Event], error)
	Check(context.Context, []byte, string, Window) ([]Record, error)
}
type Service struct{ Repository Repository }

var uuid = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)

func date(v string) bool { _, e := time.Parse("2006-01-02", v); return e == nil }
func page(v int) int {
	if v < 1 {
		return 1
	}
	if v > 100000 {
		return 100000
	}
	return v
}
func query(q Query) (Query, error) {
	q.Page = page(q.Page)
	q.Search = strings.NewReplacer("ي", "ی", "ك", "ک").Replace(strings.TrimSpace(q.Search))
	if !uuid.MatchString(q.YearID) || len(q.Search) > 200 || q.Date != "" && !date(q.Date) || q.Scope != "" && q.Scope != "center" && q.Scope != "space" && q.Scope != "instructor" {
		return q, Invalid
	}
	return q, nil
}
func (s Service) List(ctx context.Context, h []byte, c string, q Query) (Page[Record], error) {
	q, e := query(q)
	if e != nil {
		return Page[Record]{}, e
	}
	return s.Repository.List(ctx, h, c, q)
}
func (s Service) Options(ctx context.Context, h []byte, c, kind string, q Query) (Page[Choice], error) {
	if kind == "years" && q.YearID == "" {
		q.YearID = "00000000-0000-0000-0000-000000000000"
	}
	q, e := query(q)
	if e != nil {
		return Page[Choice]{}, e
	}
	if kind != "space" && kind != "instructor" && kind != "years" {
		return Page[Choice]{}, Invalid
	}
	return s.Repository.Options(ctx, h, c, kind, q)
}
func (s Service) Save(ctx context.Context, h []byte, c, id string, cmd Command) (Record, error) {
	v := &cmd.Value
	v.Title = strings.TrimSpace(v.Title)
	v.Reason = strings.TrimSpace(v.Reason)
	if !uuid.MatchString(cmd.RequestID) || id != "" && !uuid.MatchString(id) || !uuid.MatchString(v.YearID) || cmd.ExpectedRevision < 0 || id == "" && cmd.ExpectedRevision != 0 || v.Title == "" || len(v.Title) > 500 || v.Reason == "" || len(v.Reason) > 3000 || !date(v.StartsOn) || !date(v.EndsOn) || v.StartsOn > v.EndsOn || v.StartMinute < 0 || v.StartMinute >= v.EndMinute || v.EndMinute > 1440 {
		return Record{}, Invalid
	}
	if v.Scope == "center" {
		if v.ResourceID != "" {
			return Record{}, Invalid
		}
	} else if (v.Scope != "space" && v.Scope != "instructor") || !uuid.MatchString(v.ResourceID) {
		return Record{}, Invalid
	}
	return s.Repository.Save(ctx, h, c, id, cmd)
}
func (s Service) History(ctx context.Context, h []byte, c, id string, p int) (Page[Event], error) {
	if !uuid.MatchString(id) {
		return Page[Event]{}, Invalid
	}
	return s.Repository.History(ctx, h, c, id, page(p))
}
func (s Service) Check(ctx context.Context, h []byte, c string, w Window) ([]Record, error) {
	if !uuid.MatchString(w.YearID) || !date(w.Date) || w.StartMinute < 0 || w.StartMinute >= w.EndMinute || w.EndMinute > 1440 || len(w.InstructorIDs) > 100 || w.SpaceID != "" && !uuid.MatchString(w.SpaceID) {
		return nil, Invalid
	}
	for _, id := range w.InstructorIDs {
		if !uuid.MatchString(id) {
			return nil, Invalid
		}
	}
	return s.Repository.Check(ctx, h, c, w)
}
