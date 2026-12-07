// Package education owns stable course identities and each year's curriculum.
package education

import (
	"context"
	"errors"
	"regexp"
	"strings"
	"time"
)

var Invalid = errors.New("invalid educational structure")
var Conflict = errors.New("education changed or duplicate")
var Missing = errors.New("education resource unavailable")
var uuid = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)

type Catalog struct {
	Branch      string   `json:"branch"`
	CourseType  string   `json:"courseType"`
	TrackID     string   `json:"trackId"`
	Modules     []string `json:"modules"`
	ParentTitle string   `json:"parentTitle"`
	ID          string   `json:"id"`
	Kind        string   `json:"kind"`
	Code        string   `json:"code"`
	Title       string   `json:"title"`
	ParentID    string   `json:"parentId"`
	Active      bool     `json:"active"`
	Revision    int      `json:"revision"`
}
type Period struct {
	ID       string `json:"id"`
	Title    string `json:"title"`
	StartsOn string `json:"startsOn"`
	EndsOn   string `json:"endsOn"`
}
type Year struct {
	ID          string   `json:"id"`
	Title       string   `json:"title"`
	StartsOn    string   `json:"startsOn"`
	EndsOn      string   `json:"endsOn"`
	UnitMinutes int      `json:"unitMinutes"`
	Active      bool     `json:"active"`
	Revision    int      `json:"revision"`
	Periods     []Period `json:"periods"`
}
type Curriculum struct {
	CourseTitle      string `json:"courseTitle"`
	TrackTitle       string `json:"trackTitle"`
	GradeTitle       string `json:"gradeTitle"`
	ID               string `json:"id"`
	YearID           string `json:"yearId"`
	CourseID         string `json:"courseId"`
	TrackID          string `json:"trackId"`
	GradeID          string `json:"gradeId"`
	TheoryMinutes    int    `json:"theoryMinutes"`
	PracticalMinutes int    `json:"practicalMinutes"`
	SessionMinutes   []int  `json:"sessionMinutes"`
	Requirements     string `json:"requirements"`
	Active           bool   `json:"active"`
	Revision         int    `json:"revision"`
}
type Command[T any] struct {
	RequestID        string `json:"requestId"`
	ExpectedRevision int    `json:"expectedRevision"`
	Value            T      `json:"value"`
}
type Page[T any] struct {
	Items    []T `json:"items"`
	Total    int `json:"total"`
	Page     int `json:"page"`
	PageSize int `json:"pageSize"`
}
type Query struct {
	Search, Kind, ParentID, YearID, ID string
	Page                               int
}
type CopyPreview struct {
	SourceID string       `json:"sourceId"`
	TargetID string       `json:"targetId"`
	Token    string       `json:"token"`
	Items    []Curriculum `json:"items"`
	Blockers []string     `json:"blockers"`
}
type CopyCommand struct {
	RequestID string `json:"requestId"`
	SourceID  string `json:"sourceId"`
	TargetID  string `json:"targetId"`
	Token     string `json:"token"`
}
type CopyResult struct {
	Count int `json:"count"`
}
type Repository interface {
	Catalog(context.Context, []byte, string, Query) (Page[Catalog], error)
	Years(context.Context, []byte, string, Query) (Page[Year], error)
	Curriculum(context.Context, []byte, string, Query) (Page[Curriculum], error)
	SaveCatalog(context.Context, []byte, string, string, Command[Catalog]) (Catalog, error)
	SaveYear(context.Context, []byte, string, string, Command[Year]) (Year, error)
	SaveCurriculum(context.Context, []byte, string, string, Command[Curriculum]) (Curriculum, error)
	PreviewCopy(context.Context, []byte, string, string, string) (CopyPreview, error)
	Copy(context.Context, []byte, string, CopyCommand) (CopyResult, error)
}
type Service struct{ Repository Repository }

func validCommand[T any](id string, c Command[T]) bool {
	return uuid.MatchString(c.RequestID) && ((id == "" && c.ExpectedRevision == 0) || (uuid.MatchString(id) && c.ExpectedRevision > 0))
}
func title(s string) bool     { return strings.TrimSpace(s) != "" && len(s) <= 300 }
func validKind(s string) bool { return s == "course" || s == "track" || s == "grade" || s == "topic" }
func query(q Query) Query {
	q.Search = strings.NewReplacer("ي", "ی", "ك", "ک").Replace(strings.TrimSpace(q.Search))
	if q.Page < 1 {
		q.Page = 1
	}
	if q.Page > 100000 {
		q.Page = 100000
	}
	return q
}
func (s Service) Catalog(ctx context.Context, h []byte, c string, q Query) (Page[Catalog], error) {
	if !validKind(q.Kind) || (q.ParentID != "" && !uuid.MatchString(q.ParentID)) {
		return Page[Catalog]{}, Invalid
	}
	return s.Repository.Catalog(ctx, h, c, query(q))
}
func (s Service) Years(ctx context.Context, h []byte, c string, q Query) (Page[Year], error) {
	return s.Repository.Years(ctx, h, c, query(q))
}
func (s Service) Curriculum(ctx context.Context, h []byte, c string, q Query) (Page[Curriculum], error) {
	if !uuid.MatchString(q.YearID) {
		return Page[Curriculum]{}, Invalid
	}
	return s.Repository.Curriculum(ctx, h, c, query(q))
}
func (s Service) SaveCatalog(ctx context.Context, h []byte, c, id string, cmd Command[Catalog]) (Catalog, error) {
	v := cmd.Value
	if v.Branch == "" {
		v.Branch = "general"
	}
	if v.CourseType == "" {
		v.CourseType = "annual"
	}
	if v.Modules == nil {
		v.Modules = []string{}
	}
	if v.Branch != "general" && v.Branch != "technical" {
		return Catalog{}, Invalid
	}
	if v.CourseType != "annual" && v.CourseType != "modular" {
		return Catalog{}, Invalid
	}
	if v.Kind == "course" {
		if !uuid.MatchString(v.TrackID) {
			return Catalog{}, Invalid
		}
		if v.CourseType == "modular" {
			if len(v.Modules) != 5 {
				return Catalog{}, Invalid
			}
			for _, m := range v.Modules {
				if !title(m) {
					return Catalog{}, Invalid
				}
			}
		} else if len(v.Modules) > 0 {
			return Catalog{}, Invalid
		}
	} else if v.TrackID != "" || v.CourseType != "annual" || len(v.Modules) > 0 {
		return Catalog{}, Invalid
	}
	cmd.Value = v
	if !validCommand(id, cmd) || !validKind(v.Kind) || !title(v.Title) || !title(v.Code) || (v.Kind == "topic" && !uuid.MatchString(v.ParentID)) || (v.Kind != "topic" && v.ParentID != "") {
		return Catalog{}, Invalid
	}
	return s.Repository.SaveCatalog(ctx, h, c, id, cmd)
}
func date(s string) (time.Time, error) { return time.Parse("2006-01-02", s) }
func ValidYear(v Year) bool {
	a, e := date(v.StartsOn)
	b, f := date(v.EndsOn)
	if e != nil || f != nil || !b.After(a) || b.Sub(a) > 550*24*time.Hour || !title(v.Title) || v.UnitMinutes < 1 || v.UnitMinutes > 120 || len(v.Periods) > 12 {
		return false
	}
	names := map[string]bool{}
	ids := map[string]bool{}
	for _, p := range v.Periods {
		x, e := date(p.StartsOn)
		y, f := date(p.EndsOn)
		if !title(p.Title) || names[p.Title] || (p.ID != "" && (!uuid.MatchString(p.ID) || ids[p.ID])) || e != nil || f != nil || !y.After(x) || x.Before(a) || y.After(b) {
			return false
		}
		names[p.Title] = true
		ids[p.ID] = true
	}
	return true
}
func (s Service) SaveYear(ctx context.Context, h []byte, c, id string, cmd Command[Year]) (Year, error) {
	if !validCommand(id, cmd) || !ValidYear(cmd.Value) {
		return Year{}, Invalid
	}
	return s.Repository.SaveYear(ctx, h, c, id, cmd)
}
func (s Service) SaveCurriculum(ctx context.Context, h []byte, c, id string, cmd Command[Curriculum]) (Curriculum, error) {
	v := cmd.Value
	if !validCommand(id, cmd) || !uuid.MatchString(v.YearID) || !uuid.MatchString(v.CourseID) || !uuid.MatchString(v.TrackID) || !uuid.MatchString(v.GradeID) || v.TheoryMinutes < 0 || v.PracticalMinutes < 0 || v.TheoryMinutes > 100000 || v.PracticalMinutes > 100000 || v.TheoryMinutes+v.PracticalMinutes == 0 || len(v.SessionMinutes) == 0 || len(v.SessionMinutes) > 12 || len(v.Requirements) > 2000 {
		return Curriculum{}, Invalid
	}
	seen := map[int]bool{}
	for _, n := range v.SessionMinutes {
		if n < 1 || n > 1440 || seen[n] {
			return Curriculum{}, Invalid
		}
		seen[n] = true
	}
	return s.Repository.SaveCurriculum(ctx, h, c, id, cmd)
}
func (s Service) PreviewCopy(ctx context.Context, h []byte, c, source, target string) (CopyPreview, error) {
	if !uuid.MatchString(source) || !uuid.MatchString(target) || source == target {
		return CopyPreview{}, Invalid
	}
	return s.Repository.PreviewCopy(ctx, h, c, source, target)
}
func (s Service) Copy(ctx context.Context, h []byte, c string, cmd CopyCommand) (CopyResult, error) {
	if !uuid.MatchString(cmd.RequestID) || !uuid.MatchString(cmd.SourceID) || !uuid.MatchString(cmd.TargetID) || cmd.SourceID == cmd.TargetID || len(cmd.Token) != 64 {
		return CopyResult{}, Invalid
	}
	return s.Repository.Copy(ctx, h, c, cmd)
}
