// Package reports exposes personal educational projections, never private registers.
package reports

import (
	"context"
	"errors"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"
)

var Invalid = errors.New("invalid report query")
var Limit = errors.New("report export limit exceeded")
var uuid = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)

type Query struct {
	YearID     string `json:"yearId"`
	ClassID    string `json:"classId"`
	Search     string `json:"q"`
	Section    string `json:"section"`
	StartsOn   string `json:"startsOn"`
	EndsOn     string `json:"endsOn"`
	OfferingID string `json:"offeringId"`
	Module     int    `json:"module"`
	Status     string `json:"status"`
	Page       int    `json:"page"`
}
type Page[T any] struct {
	Items    []T `json:"items"`
	Total    int `json:"total"`
	Page     int `json:"page"`
	PageSize int `json:"pageSize"`
}
type Context struct {
	Today       string `json:"today"`
	Timezone    string `json:"timezone"`
	SelfStudent string `json:"selfStudent"`
	CanSearch   bool   `json:"canSearch"`
}
type Student struct {
	ID     string `json:"id"`
	Title  string `json:"title"`
	Detail string `json:"detail"`
	Active bool   `json:"active"`
}
type Authority struct {
	CanExport  bool   `json:"canExport"`
	Student    string `json:"student"`
	Name       string `json:"name"`
	StartsOn   string `json:"startsOn"`
	EndsOn     string `json:"endsOn"`
	Timezone   string `json:"timezone"`
	Today      string `json:"today"`
	Attendance bool   `json:"attendance"`
	Learning   bool   `json:"learning"`
	Family     bool   `json:"family"`
}
type Course struct {
	Active     bool     `json:"active"`
	Detail     string   `json:"detail"`
	ID         string   `json:"id"`
	Title      string   `json:"title"`
	ClassTitle string   `json:"classTitle"`
	YearTitle  string   `json:"yearTitle"`
	Modules    []string `json:"modules"`
}
type AttendanceRow struct {
	Timezone        string `json:"timezone"`
	ID              string `json:"id"`
	Date            string `json:"date"`
	StartMinute     int    `json:"startMinute"`
	EndMinute       int    `json:"endMinute"`
	TeachingMinutes int    `json:"teachingMinutes"`
	CourseTitle     string `json:"courseTitle"`
	ClassTitle      string `json:"classTitle"`
	Status          string `json:"status"`
	LateMinutes     int    `json:"lateMinutes"`
	ChangeKind      string `json:"changeKind"`
}
type AttendanceSummary struct {
	Total           int  `json:"total"`
	Present         int  `json:"present"`
	Absent          int  `json:"absent"`
	Late            int  `json:"late"`
	Excused         int  `json:"excused"`
	Pending         int  `json:"pending"`
	Upcoming        int  `json:"upcoming"`
	Cancelled       int  `json:"cancelled"`
	NotHeld         int  `json:"notHeld"`
	MarkedMinutes   int  `json:"markedMinutes"`
	LateMinutes     int  `json:"lateMinutes"`
	PresencePercent *int `json:"presencePercent"`
}
type AttendanceWeek struct {
	StartsOn string            `json:"startsOn"`
	EndsOn   string            `json:"endsOn"`
	Summary  AttendanceSummary `json:"summary"`
}
type AttendanceReport struct {
	Labels    Labels              `json:"labels"`
	Weeks     []AttendanceWeek    `json:"weeks"`
	Authority Authority           `json:"authority"`
	Query     Query               `json:"query"`
	Summary   AttendanceSummary   `json:"summary"`
	Rows      Page[AttendanceRow] `json:"rows"`
	CheckedAt string              `json:"checkedAt"`
}
type LearningRow struct {
	ID                string `json:"id"`
	OfferingID        string `json:"offeringId"`
	CourseTitle       string `json:"courseTitle"`
	ClassTitle        string `json:"classTitle"`
	Title             string `json:"title"`
	Body              string `json:"body"`
	Kind              string `json:"kind"`
	ModuleTitle       string `json:"moduleTitle"`
	State             string `json:"state"`
	OpensAt           string `json:"opensAt"`
	DueAt             string `json:"dueAt"`
	Timezone          string `json:"timezone"`
	SubmissionVersion int    `json:"submissionVersion"`
	SubmittedAt       string `json:"submittedAt"`
	Late              bool   `json:"late"`
	ReviewStatus      string `json:"reviewStatus"`
	Score             *int   `json:"score"`
	MaxScore          int    `json:"maxScore"`
	Feedback          string `json:"feedback"`
	ReleasedAt        string `json:"releasedAt"`
	Status            string `json:"status"`
}
type LearningSummary struct {
	Total       int `json:"total"`
	Assignments int `json:"assignments"`
	Missing     int `json:"missing"`
	Overdue     int `json:"overdue"`
	Submitted   int `json:"submitted"`
	Late        int `json:"late"`
	Scored      int `json:"scored"`
	Exempt      int `json:"exempt"`
	Unreleased  int `json:"unreleased"`
	Cancelled   int `json:"cancelled"`
}
// CourseStanding compares the student with classmates in the same offering:
// aggregate only, never other students' names or individual scores.
type CourseStanding struct {
	OfferingID   string  `json:"offeringId"`
	CourseTitle  string  `json:"courseTitle"`
	ClassTitle   string  `json:"classTitle"`
	Average      float64 `json:"average"`
	ClassAverage float64 `json:"classAverage"`
	Rank         int     `json:"rank"`
	ClassSize    int     `json:"classSize"`
	Scored       int     `json:"scored"`
}
type LearningReport struct {
	Labels    Labels            `json:"labels"`
	Authority Authority         `json:"authority"`
	Query     Query             `json:"query"`
	Summary   LearningSummary   `json:"summary"`
	Rows      Page[LearningRow] `json:"rows"`
	Standings []CourseStanding  `json:"standings"`
	CheckedAt string            `json:"checkedAt"`
}
type Export struct {
	Attendance *AttendanceReport `json:"attendance"`
	Learning   *LearningReport   `json:"learning"`
}
type Repository interface {
	Insights(context.Context, []byte, string, InsightQuery) (Insights, error)
	Overview(context.Context, []byte, string, OverviewQuery, bool) (Overview, error)
	OverviewOptions(context.Context, []byte, string, string, OverviewQuery, bool) (Page[OverviewChoice], error)
	LearningOverview(context.Context, []byte, string, OverviewQuery, bool) (LearningOverview, error)
	Context(context.Context, []byte, string) (Context, error)
	Students(context.Context, []byte, string, string, int) (Page[Student], error)
	Authority(context.Context, []byte, string, string, bool) (Authority, error)
	Courses(context.Context, []byte, string, string, bool, Query, int) (Page[Course], error)
	Attendance(context.Context, []byte, string, string, bool, Query) (AttendanceReport, error)
	Learning(context.Context, []byte, string, string, bool, Query) (LearningReport, error)
	Export(context.Context, []byte, string, string, bool, Query) (Export, error)
}
type Service struct{ Repository Repository }

func page(p int) int {
	if p < 1 {
		return 1
	}
	if p > 100000 {
		return 100000
	}
	return p
}
func validStudent(s string) bool { return s != "" && utf8.RuneCountInString(s) <= 100 }
func normalize(q Query) (Query, error) {
	a, e := time.Parse("2006-01-02", q.StartsOn)
	b, ee := time.Parse("2006-01-02", q.EndsOn)
	if utf8.RuneCountInString(q.Search) > 100 || e != nil || ee != nil || a.After(b) || b.Sub(a) > 365*24*time.Hour || (q.OfferingID != "" && !uuid.MatchString(q.OfferingID)) || q.Module < 0 || q.Module > 5 {
		return q, Invalid
	}
	for _, id := range []string{q.YearID, q.ClassID} {
		if id != "" && !uuid.MatchString(id) {
			return q, Invalid
		}
	}
	q.Page = page(q.Page)
	return q, nil
}
func (s Service) Context(ctx context.Context, h []byte, c string) (Context, error) {
	return s.Repository.Context(ctx, h, c)
}
func (s Service) Students(ctx context.Context, h []byte, c, q string, p int) (Page[Student], error) {
	if utf8.RuneCountInString(q) > 100 {
		return Page[Student]{}, Invalid
	}
	return s.Repository.Students(ctx, h, c, strings.TrimSpace(q), page(p))
}
func (s Service) Authority(ctx context.Context, h []byte, c, student string, family bool) (Authority, error) {
	if !validStudent(student) {
		return Authority{}, Invalid
	}
	return s.Repository.Authority(ctx, h, c, student, family)
}
func (s Service) Courses(ctx context.Context, h []byte, c, student string, family bool, q Query, p int) (Page[Course], error) {
	q, e := normalize(q)
	if !validStudent(student) || e != nil {
		return Page[Course]{}, Invalid
	}
	return s.Repository.Courses(ctx, h, c, student, family, q, page(p))
}
func (s Service) Attendance(ctx context.Context, h []byte, c, student string, family bool, q Query) (AttendanceReport, error) {
	q, e := normalize(q)
	if !validStudent(student) || e != nil || q.Module != 0 {
		return AttendanceReport{}, Invalid
	}
	switch q.Status {
	case "", "present", "absent", "late", "excused", "pending", "upcoming", "cancelled", "not_held":
	default:
		return AttendanceReport{}, Invalid
	}
	return s.Repository.Attendance(ctx, h, c, student, family, q)
}
func (s Service) Learning(ctx context.Context, h []byte, c, student string, family bool, q Query) (LearningReport, error) {
	q, e := normalize(q)
	if !validStudent(student) || e != nil {
		return LearningReport{}, Invalid
	}
	switch q.Status {
	case "", "missing", "overdue", "submitted", "late", "scored", "exempt", "unreleased", "cancelled", "not_submitted", "all_submitted", "all_late", "awaiting_result":
	default:
		return LearningReport{}, Invalid
	}
	return s.Repository.Learning(ctx, h, c, student, family, q)
}
func (s Service) Export(ctx context.Context, h []byte, c, student string, family bool, q Query) (Export, error) {
	q, e := normalize(q)
	if !validStudent(student) || e != nil {
		return Export{}, Invalid
	}
	if q.Section != "attendance" && q.Section != "learning" {
		return Export{}, Invalid
	}
	if q.Section == "attendance" {
		if q.Module != 0 {
			return Export{}, Invalid
		}
		switch q.Status {
		case "", "present", "absent", "late", "excused", "pending", "upcoming", "cancelled", "not_held":
		default:
			return Export{}, Invalid
		}
	} else {
		switch q.Status {
		case "", "missing", "overdue", "submitted", "late", "scored", "exempt", "unreleased", "cancelled", "not_submitted", "all_submitted", "all_late", "awaiting_result":
		default:
			return Export{}, Invalid
		}
	}
	return s.Repository.Export(ctx, h, c, student, family, q)
}
