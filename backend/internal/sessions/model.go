// Package sessions owns unpublished session drafts and live feasibility reports.
// A feasible draft is not a reservation or a published teaching session.
package sessions

import (
	"context"
	"errors"
	"regexp"
	"strings"
	"time"
)

var Invalid = errors.New("invalid session draft")
var Missing = errors.New("session draft missing")
var Conflict = errors.New("session draft changed")

type Input struct {
	YearID        string   `json:"yearId"`
	OfferingID    string   `json:"offeringId"`
	SpaceID       string   `json:"spaceId"`
	Date          string   `json:"date"`
	StartMinute   int      `json:"startMinute"`
	EndMinute     int      `json:"endMinute"`
	LessonKind    string   `json:"lessonKind"`
	InstructorIDs []string `json:"instructorIds"`
	Note          string   `json:"note"`
	Enabled       bool     `json:"enabled"`
}
type Choice struct {
	ID                  string `json:"id"`
	Title               string `json:"title"`
	Detail              string `json:"detail"`
	Active              bool   `json:"active"`
	StartsOn            string `json:"startsOn"`
	EndsOn              string `json:"endsOn"`
	Timezone            string `json:"timezone"`
	PreferredSpaceID    string `json:"preferredSpaceId"`
	PreferredSpaceTitle string `json:"preferredSpaceTitle"`
}
type Draft struct {
	Input
	ID            string   `json:"id"`
	Revision      int      `json:"revision"`
	OfferingTitle string   `json:"offeringTitle"`
	ClassTitle    string   `json:"classTitle"`
	SpaceTitle    string   `json:"spaceTitle"`
	Instructors   []Choice `json:"instructors"`
}
type Issue struct {
	Code    string `json:"code"`
	Message string `json:"message"`
}
type Report struct {
	Feasible     bool    `json:"feasible"`
	Blockers     []Issue `json:"blockers"`
	Warnings     []Issue `json:"warnings"`
	Participants int     `json:"participants"`
	Minutes      int     `json:"minutes"`
	Timezone     string  `json:"timezone"`
	CheckedAt    string  `json:"checkedAt"`
}
type Detail struct {
	Draft  Draft  `json:"draft"`
	Report Report `json:"report"`
}
type Command struct {
	RequestID        string `json:"requestId"`
	ExpectedRevision int    `json:"expectedRevision"`
	Reason           string `json:"reason"`
	Value            Input  `json:"value"`
}
type Query struct {
	YearID, Search, Date, OfferingID, Kind string
	Page                                   int
}
type Page[T any] struct {
	Items    []T `json:"items"`
	Total    int `json:"total"`
	Page     int `json:"page"`
	PageSize int `json:"pageSize"`
}
type Event struct {
	ID        int64  `json:"id"`
	Action    string `json:"action"`
	Actor     string `json:"actor"`
	Reason    string `json:"reason"`
	CreatedAt string `json:"createdAt"`
	Before    *Draft `json:"before"`
	After     *Draft `json:"after"`
}
type Repository interface {
	List(context.Context, []byte, string, Query) (Page[Draft], error)
	Read(context.Context, []byte, string, string) (Detail, error)
	Save(context.Context, []byte, string, string, Command) (Detail, error)
	Check(context.Context, []byte, string, string, Input) (Report, error)
	Options(context.Context, []byte, string, Query) (Page[Choice], error)
	History(context.Context, []byte, string, string, int) (Page[Event], error)
}
type Service struct{ Repository Repository }

var uuid = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)

func valid(v Input) bool {
	if !uuid.MatchString(v.YearID) || !uuid.MatchString(v.OfferingID) || !uuid.MatchString(v.SpaceID) || v.StartMinute < 0 || v.StartMinute >= v.EndMinute || v.EndMinute > 1440 || (v.LessonKind != "theory" && v.LessonKind != "practical") || len(v.InstructorIDs) < 1 || len(v.InstructorIDs) > 20 || len(v.Note) > 6000 {
		return false
	}
	if _, e := time.Parse("2006-01-02", v.Date); e != nil {
		return false
	}
	seen := map[string]bool{}
	for _, id := range v.InstructorIDs {
		if !uuid.MatchString(id) || seen[id] {
			return false
		}
		seen[id] = true
	}
	return true
}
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
func (s Service) List(ctx context.Context, h []byte, c string, q Query) (Page[Draft], error) {
	q = normalize(q)
	if !uuid.MatchString(q.YearID) || len(q.Search) > 200 {
		return Page[Draft]{}, Invalid
	}
	if q.Date != "" {
		if _, e := time.Parse("2006-01-02", q.Date); e != nil {
			return Page[Draft]{}, Invalid
		}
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
	if !valid(cmd.Value) || !uuid.MatchString(cmd.RequestID) || cmd.ExpectedRevision < 0 || id == "" && cmd.ExpectedRevision != 0 || id != "" && !uuid.MatchString(id) || cmd.Reason == "" || len(cmd.Reason) > 3000 {
		return Detail{}, Invalid
	}
	return s.Repository.Save(ctx, h, c, id, cmd)
}
func (s Service) Check(ctx context.Context, h []byte, c, id string, v Input) (Report, error) {
	if !valid(v) || id != "" && !uuid.MatchString(id) {
		return Report{}, Invalid
	}
	return s.Repository.Check(ctx, h, c, id, v)
}
func (s Service) Options(ctx context.Context, h []byte, c string, q Query) (Page[Choice], error) {
	q = normalize(q)
	if len(q.Search) > 200 || (q.Kind != "years" && !uuid.MatchString(q.YearID)) || q.OfferingID != "" && !uuid.MatchString(q.OfferingID) {
		return Page[Choice]{}, Invalid
	}
	return s.Repository.Options(ctx, h, c, q)
}
func (s Service) History(ctx context.Context, h []byte, c, id string, p int) (Page[Event], error) {
	if !uuid.MatchString(id) {
		return Page[Event]{}, Invalid
	}
	return s.Repository.History(ctx, h, c, id, page(p))
}
