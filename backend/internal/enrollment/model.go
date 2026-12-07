// Package enrollment owns annual student records and effective-dated memberships.
// Scheduling and attendance consume these dates; they do not own student identity.
package enrollment

import (
	"context"
	"errors"
	"regexp"
	"strings"
	"time"
)

var Invalid = errors.New("invalid enrollment")
var Missing = errors.New("enrollment missing")
var Conflict = errors.New("enrollment changed")

type RuleError struct{ Message string }

func (e RuleError) Error() string { return e.Message }

type Profile struct {
	ID         string            `json:"id"`
	YearID     string            `json:"yearId"`
	Username   string            `json:"username"`
	Name       string            `json:"name"`
	TrackID    string            `json:"trackId"`
	TrackTitle string            `json:"trackTitle"`
	GradeID    string            `json:"gradeId"`
	GradeTitle string            `json:"gradeTitle"`
	StartsOn   string            `json:"startsOn"`
	EndsOn     string            `json:"endsOn"`
	Note       string            `json:"note"`
	Revision   int               `json:"revision"`
	Classes    []ClassMembership `json:"classes"`
	Units      []Unit            `json:"units"`
}
type ClassMembership struct {
	ID       string `json:"id"`
	ClassID  string `json:"classId"`
	Title    string `json:"title"`
	StartsOn string `json:"startsOn"`
	EndsOn   string `json:"endsOn"`
	Revision int    `json:"revision"`
}
type Unit struct {
	ID           string `json:"id"`
	OfferingID   string `json:"offeringId"`
	MembershipID string `json:"membershipId"`
	Title        string `json:"title"`
	StartsOn     string `json:"startsOn"`
	EndsOn       string `json:"endsOn"`
	Revision     int    `json:"revision"`
}
type Choice struct {
	StartsOn string `json:"startsOn"`
	EndsOn   string `json:"endsOn"`
	ID       string `json:"id"`
	Title    string `json:"title"`
	Detail   string `json:"detail"`
	Active   bool   `json:"active"`
}
type Event struct {
	ID        int64  `json:"id"`
	Action    string `json:"action"`
	Actor     string `json:"actor"`
	CreatedAt string `json:"createdAt"`
	Payload   any    `json:"payload"`
}
type Page[T any] struct {
	Items    []T `json:"items"`
	Total    int `json:"total"`
	Page     int `json:"page"`
	PageSize int `json:"pageSize"`
}
type Query struct {
	YearID, Search, ProfileID, Kind, MembershipID string
	Page                                          int
}
type Command[T any] struct {
	RequestID        string `json:"requestId"`
	ExpectedRevision int    `json:"expectedRevision"`
	Value            T      `json:"value"`
}
type Placement struct {
	ClassID  string `json:"classId"`
	StartsOn string `json:"startsOn"`
	EndsOn   string `json:"endsOn"`
}
type Transfer struct {
	MembershipID string `json:"membershipId"`
	ClassID      string `json:"classId"`
	EffectiveOn  string `json:"effectiveOn"`
	Reason       string `json:"reason"`
}
type Selection struct {
	MembershipID string `json:"membershipId"`
	OfferingID   string `json:"offeringId"`
	StartsOn     string `json:"startsOn"`
	EndsOn       string `json:"endsOn"`
}
type Repository interface {
	Years(context.Context, []byte, string, Query) (Page[Year], error)
	List(context.Context, []byte, string, Query) (Page[Profile], error)
	Read(context.Context, []byte, string, string) (Profile, error)
	Save(context.Context, []byte, string, string, Command[Profile]) (Profile, error)
	Place(context.Context, []byte, string, string, Command[Placement]) (Profile, error)
	Transfer(context.Context, []byte, string, string, Command[Transfer]) (Profile, error)
	Select(context.Context, []byte, string, string, Command[Selection]) (Profile, error)
	Options(context.Context, []byte, string, Query) (Page[Choice], error)
	History(context.Context, []byte, string, string, int) (Page[Event], error)
}
type Service struct{ Repository Repository }

var uuid = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)

func dates(a, b string) bool {
	x, e := time.Parse("2006-01-02", a)
	y, f := time.Parse("2006-01-02", b)
	return e == nil && f == nil && !y.Before(x)
}
func valid[T any](c Command[T]) bool { return uuid.MatchString(c.RequestID) && c.ExpectedRevision >= 0 }
func normalized(q Query) Query {
	if q.Page < 1 {
		q.Page = 1
	}
	if q.Page > 100000 {
		q.Page = 100000
	}
	q.Search = strings.NewReplacer("ي", "ی", "ك", "ک").Replace(strings.TrimSpace(q.Search))
	return q
}
func (s Service) List(ctx context.Context, h []byte, c string, q Query) (Page[Profile], error) {
	if !uuid.MatchString(q.YearID) || len(q.Search) > 300 {
		return Page[Profile]{}, Invalid
	}
	return s.Repository.List(ctx, h, c, normalized(q))
}
func (s Service) Read(ctx context.Context, h []byte, c, id string) (Profile, error) {
	if !uuid.MatchString(id) {
		return Profile{}, Missing
	}
	return s.Repository.Read(ctx, h, c, id)
}
func (s Service) Save(ctx context.Context, h []byte, c, id string, cmd Command[Profile]) (Profile, error) {
	v := cmd.Value
	v.Note = strings.TrimSpace(v.Note)
	cmd.Value = v
	if !valid(cmd) || (id != "" && !uuid.MatchString(id)) || !uuid.MatchString(v.YearID) || !uuid.MatchString(v.TrackID) || !uuid.MatchString(v.GradeID) || strings.TrimSpace(v.Username) == "" || len(v.Username) > 100 || len(v.Note) > 3000 || !dates(v.StartsOn, v.EndsOn) {
		return Profile{}, Invalid
	}
	return s.Repository.Save(ctx, h, c, id, cmd)
}
func (s Service) Place(ctx context.Context, h []byte, c, id string, cmd Command[Placement]) (Profile, error) {
	v := cmd.Value
	if !valid(cmd) || !uuid.MatchString(id) || !uuid.MatchString(v.ClassID) || !dates(v.StartsOn, v.EndsOn) {
		return Profile{}, Invalid
	}
	return s.Repository.Place(ctx, h, c, id, cmd)
}
func (s Service) Transfer(ctx context.Context, h []byte, c, id string, cmd Command[Transfer]) (Profile, error) {
	v := cmd.Value
	v.Reason = strings.TrimSpace(v.Reason)
	cmd.Value = v
	if !valid(cmd) || !uuid.MatchString(id) || !uuid.MatchString(v.ClassID) || !uuid.MatchString(v.MembershipID) || !dates(v.EffectiveOn, v.EffectiveOn) || v.Reason == "" || len(v.Reason) > 1000 {
		return Profile{}, Invalid
	}
	return s.Repository.Transfer(ctx, h, c, id, cmd)
}
func (s Service) Select(ctx context.Context, h []byte, c, id string, cmd Command[Selection]) (Profile, error) {
	v := cmd.Value
	if !valid(cmd) || !uuid.MatchString(id) || !uuid.MatchString(v.MembershipID) || !uuid.MatchString(v.OfferingID) || !dates(v.StartsOn, v.EndsOn) {
		return Profile{}, Invalid
	}
	return s.Repository.Select(ctx, h, c, id, cmd)
}
func (s Service) Options(ctx context.Context, h []byte, c string, q Query) (Page[Choice], error) {
	if len(q.Search) > 300 || (q.Kind != "students" && q.Kind != "tracks" && q.Kind != "grades" && !uuid.MatchString(q.ProfileID)) || (q.Kind != "students" && q.Kind != "tracks" && q.Kind != "grades" && q.Kind != "classes" && q.Kind != "offerings") {
		return Page[Choice]{}, Invalid
	}
	return s.Repository.Options(ctx, h, c, normalized(q))
}
func (s Service) History(ctx context.Context, h []byte, c, id string, page int) (Page[Event], error) {
	if !uuid.MatchString(id) {
		return Page[Event]{}, Missing
	}
	return s.Repository.History(ctx, h, c, id, normalized(Query{Page: page}).Page)
}

func (s Service) Years(ctx context.Context, h []byte, c string, q Query) (Page[Year], error) {
	if len(q.Search) > 300 {
		return Page[Year]{}, Invalid
	}
	return s.Repository.Years(ctx, h, c, normalized(q))
}
