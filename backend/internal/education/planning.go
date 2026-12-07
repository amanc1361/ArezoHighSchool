package education

import (
	"context"
	"strings"
)

// Planning records reference educational identities. Scheduling owns feasibility
// calculations and, later, session reservations. A preferred space is not a reservation.
type ResourceDefinition struct {
	ID       string `json:"id"`
	Kind     string `json:"kind"`
	Code     string `json:"code"`
	Title    string `json:"title"`
	Active   bool   `json:"active"`
	Revision int    `json:"revision"`
}
type StockItem struct {
	ID       string `json:"id"`
	Title    string `json:"title"`
	Quantity int    `json:"quantity"`
}
type SpaceRecord struct {
	ID        string      `json:"id"`
	Code      string      `json:"code"`
	Title     string      `json:"title"`
	KindID    string      `json:"kindId"`
	KindTitle string      `json:"kindTitle"`
	Capacity  int         `json:"capacity"`
	Location  string      `json:"location"`
	Equipment []StockItem `json:"equipment"`
	Active    bool        `json:"active"`
	Revision  int         `json:"revision"`
}
type ClassRecord struct {
	ID         string `json:"id"`
	YearID     string `json:"yearId"`
	TrackID    string `json:"trackId"`
	TrackTitle string `json:"trackTitle"`
	GradeID    string `json:"gradeId"`
	GradeTitle string `json:"gradeTitle"`
	Code       string `json:"code"`
	Title      string `json:"title"`
	Capacity   int    `json:"capacity"`
	Active     bool   `json:"active"`
	Revision   int    `json:"revision"`
}
type PlanningOption struct {
	ID     string `json:"id"`
	Title  string `json:"title"`
	Detail string `json:"detail"`
	Active bool   `json:"active"`
}
type Offering struct {
	ID               string           `json:"id"`
	YearID           string           `json:"yearId"`
	PeriodID         string           `json:"periodId"`
	PeriodTitle      string           `json:"periodTitle"`
	ClassID          string           `json:"classId"`
	ClassTitle       string           `json:"classTitle"`
	CourseID         string           `json:"courseId"`
	CourseTitle      string           `json:"courseTitle"`
	Title            string           `json:"title"`
	Capacity         int              `json:"capacity"`
	TheoryMinutes    int              `json:"theoryMinutes"`
	PracticalMinutes int              `json:"practicalMinutes"`
	SessionMinutes   []int            `json:"sessionMinutes"`
	SpaceKindID      string           `json:"spaceKindId"`
	SpaceKindTitle   string           `json:"spaceKindTitle"`
	SpaceID          string           `json:"spaceId"`
	SpaceTitle       string           `json:"spaceTitle"`
	Instructors      []PlanningOption `json:"instructors"`
	Equipment        []StockItem      `json:"equipment"`
	Active           bool             `json:"active"`
	Revision         int              `json:"revision"`
	Blockers         []string         `json:"blockers"`
}
type SpaceCheck struct {
	SpaceID  string   `json:"spaceId"`
	Title    string   `json:"title"`
	Capacity int      `json:"capacity"`
	Suitable bool     `json:"suitable"`
	Blockers []string `json:"blockers"`
}
type SpaceNeed struct {
	KindID    string      `json:"kindId"`
	Capacity  int         `json:"capacity"`
	Equipment []StockItem `json:"equipment"`
}
type PlanningQuery struct {
	Query
	CourseID string
}
type PlanningRepository interface {
	Definitions(context.Context, []byte, string, Query) (Page[ResourceDefinition], error)
	SaveDefinition(context.Context, []byte, string, string, Command[ResourceDefinition]) (ResourceDefinition, error)
	Spaces(context.Context, []byte, string, Query) (Page[SpaceRecord], error)
	Space(context.Context, []byte, string, string) (SpaceRecord, error)
	SaveSpace(context.Context, []byte, string, string, Command[SpaceRecord]) (SpaceRecord, error)
	Classes(context.Context, []byte, string, Query) (Page[ClassRecord], error)
	SaveClass(context.Context, []byte, string, string, Command[ClassRecord]) (ClassRecord, error)
	Offerings(context.Context, []byte, string, Query) (Page[Offering], error)
	Offering(context.Context, []byte, string, string) (Offering, error)
	SaveOffering(context.Context, []byte, string, string, Command[Offering]) (Offering, error)
	PlanningOptions(context.Context, []byte, string, PlanningQuery) (Page[PlanningOption], error)
	CheckSpaces(context.Context, []byte, string, Query, SpaceNeed) (Page[SpaceCheck], error)
}
type PlanningService struct{ Repository PlanningRepository }
type PlanningRuleError struct{ Message string }

func (e PlanningRuleError) Error() string { return e.Message }
func (e PlanningRuleError) Unwrap() error { return Invalid }
func rule(message string) error           { return PlanningRuleError{Message: message} }
func validStock(items []StockItem) bool {
	if len(items) > 100 {
		return false
	}
	seen := map[string]bool{}
	for _, v := range items {
		if !uuid.MatchString(v.ID) || v.Quantity < 1 || v.Quantity > 100000 || seen[v.ID] {
			return false
		}
		seen[v.ID] = true
	}
	return true
}
func (s PlanningService) Definitions(ctx context.Context, h []byte, c string, q Query) (Page[ResourceDefinition], error) {
	if q.Kind != "space-type" && q.Kind != "equipment" {
		return Page[ResourceDefinition]{}, Invalid
	}
	return s.Repository.Definitions(ctx, h, c, query(q))
}
func (s PlanningService) SaveDefinition(ctx context.Context, h []byte, c, id string, cmd Command[ResourceDefinition]) (ResourceDefinition, error) {
	v := cmd.Value
	v.Title = strings.TrimSpace(v.Title)
	v.Code = strings.TrimSpace(v.Code)
	cmd.Value = v
	if !validCommand(id, cmd) || !title(v.Title) || !title(v.Code) || (v.Kind != "space-type" && v.Kind != "equipment") {
		return v, Invalid
	}
	return s.Repository.SaveDefinition(ctx, h, c, id, cmd)
}
func (s PlanningService) Spaces(ctx context.Context, h []byte, c string, q Query) (Page[SpaceRecord], error) {
	return s.Repository.Spaces(ctx, h, c, query(q))
}
func (s PlanningService) Space(ctx context.Context, h []byte, c, id string) (SpaceRecord, error) {
	if !uuid.MatchString(id) {
		return SpaceRecord{}, Missing
	}
	return s.Repository.Space(ctx, h, c, id)
}
func (s PlanningService) SaveSpace(ctx context.Context, h []byte, c, id string, cmd Command[SpaceRecord]) (SpaceRecord, error) {
	v := cmd.Value
	if !validCommand(id, cmd) || !title(v.Title) || !title(v.Code) || !uuid.MatchString(v.KindID) || v.Capacity < 1 || v.Capacity > 10000 || len(v.Location) > 1000 || !validStock(v.Equipment) {
		return v, Invalid
	}
	return s.Repository.SaveSpace(ctx, h, c, id, cmd)
}
func (s PlanningService) Classes(ctx context.Context, h []byte, c string, q Query) (Page[ClassRecord], error) {
	if !uuid.MatchString(q.YearID) {
		return Page[ClassRecord]{}, Invalid
	}
	return s.Repository.Classes(ctx, h, c, query(q))
}
func (s PlanningService) SaveClass(ctx context.Context, h []byte, c, id string, cmd Command[ClassRecord]) (ClassRecord, error) {
	v := cmd.Value
	if !validCommand(id, cmd) || !title(v.Title) || !title(v.Code) || !uuid.MatchString(v.YearID) || !uuid.MatchString(v.TrackID) || !uuid.MatchString(v.GradeID) || v.Capacity < 1 || v.Capacity > 10000 {
		return v, Invalid
	}
	return s.Repository.SaveClass(ctx, h, c, id, cmd)
}
func (s PlanningService) Offerings(ctx context.Context, h []byte, c string, q Query) (Page[Offering], error) {
	if !uuid.MatchString(q.YearID) {
		return Page[Offering]{}, Invalid
	}
	return s.Repository.Offerings(ctx, h, c, query(q))
}
func (s PlanningService) Offering(ctx context.Context, h []byte, c, id string) (Offering, error) {
	if !uuid.MatchString(id) {
		return Offering{}, Missing
	}
	return s.Repository.Offering(ctx, h, c, id)
}
func (s PlanningService) SaveOffering(ctx context.Context, h []byte, c, id string, cmd Command[Offering]) (Offering, error) {
	v := cmd.Value
	if !validCommand(id, cmd) || !title(v.Title) || !uuid.MatchString(v.YearID) || !uuid.MatchString(v.ClassID) || !uuid.MatchString(v.CourseID) || !uuid.MatchString(v.PeriodID) || !uuid.MatchString(v.SpaceKindID) || !uuid.MatchString(v.SpaceID) || v.Capacity < 1 || v.Capacity > 10000 || v.TheoryMinutes < 0 || v.PracticalMinutes < 0 || v.TheoryMinutes+v.PracticalMinutes < 1 || v.TheoryMinutes > 100000 || v.PracticalMinutes > 100000 || len(v.SessionMinutes) < 1 || len(v.SessionMinutes) > 12 || len(v.Instructors) < 1 || len(v.Instructors) > 10 || !validStock(v.Equipment) {
		return v, Invalid
	}
	seen := map[string]bool{}
	for _, i := range v.Instructors {
		if !uuid.MatchString(i.ID) || seen[i.ID] {
			return v, Invalid
		}
		seen[i.ID] = true
	}
	durations := map[int]bool{}
	for _, n := range v.SessionMinutes {
		if n < 1 || n > 1440 || durations[n] {
			return v, Invalid
		}
		durations[n] = true
	}
	return s.Repository.SaveOffering(ctx, h, c, id, cmd)
}
func (s PlanningService) Options(ctx context.Context, h []byte, c string, q PlanningQuery) (Page[PlanningOption], error) {
	if (q.Kind != "instructor" && q.Kind != "period") || !uuid.MatchString(q.YearID) || (q.Kind == "instructor" && !uuid.MatchString(q.CourseID)) {
		return Page[PlanningOption]{}, Invalid
	}
	q.Query = query(q.Query)
	return s.Repository.PlanningOptions(ctx, h, c, q)
}
func (s PlanningService) CheckSpaces(ctx context.Context, h []byte, c string, q Query, need SpaceNeed) (Page[SpaceCheck], error) {
	if !uuid.MatchString(need.KindID) || need.Capacity < 1 || need.Capacity > 10000 || !validStock(need.Equipment) {
		return Page[SpaceCheck]{}, Invalid
	}
	return s.Repository.CheckSpaces(ctx, h, c, query(q), need)
}
