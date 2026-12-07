// Package guardians owns explicit, dated family access. A relationship never
// inherits administrative access and never duplicates an account or enrollment.
package guardians

import (
	"context"
	"errors"
	"regexp"
	"strings"
	"time"
)

var Invalid = errors.New("invalid guardian relationship")
var Missing = errors.New("guardian relationship missing")
var Conflict = errors.New("guardian relationship changed")

type RuleError struct{ Message string }

func (e RuleError) Error() string { return e.Message }

type Scopes struct {
	Attendance bool `json:"attendance"`
	Learning   bool `json:"learning"`
	Enrollment bool `json:"enrollment"`
	Classes    bool `json:"classes"`
	Units      bool `json:"units"`
}
type Input struct {
	Guardian string `json:"guardian"`
	Student  string `json:"student"`
	Kind     string `json:"kind"`
	StartsOn string `json:"startsOn"`
	EndsOn   string `json:"endsOn"`
	Active   bool   `json:"active"`
	Scopes   Scopes `json:"scopes"`
	Reason   string `json:"reason"`
}
type Link struct {
	ID           string `json:"id"`
	Guardian     string `json:"guardian"`
	GuardianName string `json:"guardianName"`
	Student      string `json:"student"`
	StudentName  string `json:"studentName"`
	Kind         string `json:"kind"`
	KindTitle    string `json:"kindTitle"`
	StartsOn     string `json:"startsOn"`
	EndsOn       string `json:"endsOn"`
	Active       bool   `json:"active"`
	Scopes       Scopes `json:"scopes"`
	Revision     int    `json:"revision"`
	Status       string `json:"status"`
}
type Choice struct {
	ID     string `json:"id"`
	Title  string `json:"title"`
	Detail string `json:"detail"`
	Active bool   `json:"active"`
}
type Settings struct {
	Today    string `json:"today"`
	Timezone string `json:"timezone"`
	Kinds    []Kind `json:"kinds"`
}
type Kind struct {
	Code  string `json:"code"`
	Title string `json:"title"`
}
type Event struct {
	ID        int64  `json:"id"`
	Action    string `json:"action"`
	Actor     string `json:"actor"`
	Reason    string `json:"reason"`
	CreatedAt string `json:"createdAt"`
	Before    *Link  `json:"before"`
	After     *Link  `json:"after"`
}
type Page[T any] struct {
	Items    []T `json:"items"`
	Total    int `json:"total"`
	Page     int `json:"page"`
	PageSize int `json:"pageSize"`
}
type Query struct {
	Search, Student, Kind string
	Page                  int
}
type Command struct {
	RequestID        string `json:"requestId"`
	ExpectedRevision int    `json:"expectedRevision"`
	Value            Input  `json:"value"`
}
type Child struct {
	Student   string `json:"student"`
	Name      string `json:"name"`
	KindTitle string `json:"kindTitle"`
	StartsOn  string `json:"startsOn"`
	EndsOn    string `json:"endsOn"`
	Scopes    Scopes `json:"scopes"`
}
type Annual struct {
	ID        string `json:"id"`
	YearTitle string `json:"yearTitle"`
	StartsOn  string `json:"startsOn"`
	EndsOn    string `json:"endsOn"`
}
type Education struct {
	TrackTitle string `json:"trackTitle"`
	GradeTitle string `json:"gradeTitle"`
}
type Activity struct {
	Title    string `json:"title"`
	StartsOn string `json:"startsOn"`
	EndsOn   string `json:"endsOn"`
}
type ChildRecord struct {
	Student   string     `json:"student"`
	Name      string     `json:"name"`
	Annual    Annual     `json:"annual"`
	Scopes    Scopes     `json:"scopes"`
	Education *Education `json:"education"`
	Classes   []Activity `json:"classes"`
	Units     []Activity `json:"units"`
}
type Repository interface {
	List(context.Context, []byte, string, Query) (Page[Link], error)
	Read(context.Context, []byte, string, string) (Link, error)
	Save(context.Context, []byte, string, string, Command) (Link, error)
	Options(context.Context, []byte, string, Query) (Page[Choice], error)
	Settings(context.Context, []byte, string) (Settings, error)
	Child(context.Context, []byte, string, string) (Child, error)
	History(context.Context, []byte, string, string, int) (Page[Event], error)
	Children(context.Context, []byte, string, Query) (Page[Child], error)
	Annuals(context.Context, []byte, string, string, int) (Page[Annual], error)
	ChildRecord(context.Context, []byte, string, string, string) (ChildRecord, error)
}
type Service struct{ Repository Repository }

var uuid = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)

func normalize(q Query) Query {
	q.Search = strings.NewReplacer("ي", "ی", "ك", "ک").Replace(strings.TrimSpace(q.Search))
	if q.Page < 1 {
		q.Page = 1
	}
	if q.Page > 100000 {
		q.Page = 100000
	}
	return q
}
func (s Service) List(ctx context.Context, h []byte, c string, q Query) (Page[Link], error) {
	if len(q.Search) > 300 || len(q.Student) > 100 {
		return Page[Link]{}, Invalid
	}
	return s.Repository.List(ctx, h, c, normalize(q))
}
func (s Service) Read(ctx context.Context, h []byte, c, id string) (Link, error) {
	if !uuid.MatchString(id) {
		return Link{}, Missing
	}
	return s.Repository.Read(ctx, h, c, id)
}
func (s Service) Save(ctx context.Context, h []byte, c, id string, cmd Command) (Link, error) {
	v := cmd.Value
	v.Guardian = strings.TrimSpace(v.Guardian)
	v.Student = strings.TrimSpace(v.Student)
	v.Reason = strings.TrimSpace(v.Reason)
	cmd.Value = v
	a, e := time.Parse("2006-01-02", v.StartsOn)
	b, f := time.Parse("2006-01-02", v.EndsOn)
	if !uuid.MatchString(cmd.RequestID) || (id != "" && !uuid.MatchString(id)) || cmd.ExpectedRevision < 0 || v.Guardian == "" || v.Student == "" || v.Guardian == v.Student || len(v.Guardian) > 100 || len(v.Student) > 100 || v.Kind == "" || len(v.Kind) > 50 || v.Reason == "" || len(v.Reason) > 2000 || e != nil || f != nil || b.Before(a) || (v.Active && !v.Scopes.Enrollment && !v.Scopes.Classes && !v.Scopes.Units && !v.Scopes.Attendance && !v.Scopes.Learning) {
		return Link{}, Invalid
	}
	return s.Repository.Save(ctx, h, c, id, cmd)
}
func (s Service) Options(ctx context.Context, h []byte, c string, q Query) (Page[Choice], error) {
	if (q.Kind != "guardians" && q.Kind != "students") || len(q.Search) > 300 || len(q.Student) > 100 {
		return Page[Choice]{}, Invalid
	}
	return s.Repository.Options(ctx, h, c, normalize(q))
}
func (s Service) Settings(ctx context.Context, h []byte, c string) (Settings, error) {
	return s.Repository.Settings(ctx, h, c)
}
func (s Service) Child(ctx context.Context, h []byte, c, student string) (Child, error) {
	if student == "" || len(student) > 100 {
		return Child{}, Missing
	}
	return s.Repository.Child(ctx, h, c, student)
}
func (s Service) History(ctx context.Context, h []byte, c, id string, page int) (Page[Event], error) {
	if !uuid.MatchString(id) {
		return Page[Event]{}, Missing
	}
	return s.Repository.History(ctx, h, c, id, normalize(Query{Page: page}).Page)
}
func (s Service) Children(ctx context.Context, h []byte, c string, q Query) (Page[Child], error) {
	if len(q.Search) > 300 {
		return Page[Child]{}, Invalid
	}
	return s.Repository.Children(ctx, h, c, normalize(q))
}
func (s Service) Annuals(ctx context.Context, h []byte, c, student string, page int) (Page[Annual], error) {
	if student == "" || len(student) > 100 {
		return Page[Annual]{}, Missing
	}
	return s.Repository.Annuals(ctx, h, c, student, normalize(Query{Page: page}).Page)
}
func (s Service) ChildRecord(ctx context.Context, h []byte, c, student, id string) (ChildRecord, error) {
	if !uuid.MatchString(id) || student == "" || len(student) > 100 {
		return ChildRecord{}, Missing
	}
	return s.Repository.ChildRecord(ctx, h, c, student, id)
}
