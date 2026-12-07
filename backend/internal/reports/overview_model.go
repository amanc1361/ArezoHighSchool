package reports

import (
	"context"
	"strings"
)

type OverviewQuery struct {
	Module     int    `json:"module"`
	StartsOn   string `json:"startsOn"`
	EndsOn     string `json:"endsOn"`
	YearID     string `json:"yearId"`
	ClassID    string `json:"classId"`
	OfferingID string `json:"offeringId"`
	Search     string `json:"q"`
	Focus      string `json:"focus"`
	Order      string `json:"order"`
	Page       int    `json:"page"`
}
type OverviewChoice struct {
	ID      string   `json:"id"`
	Title   string   `json:"title"`
	Detail  string   `json:"detail"`
	Active  bool     `json:"active"`
	Modules []string `json:"modules"`
}
type OverviewStudent struct {
	Student string            `json:"student"`
	Name    string            `json:"name"`
	Summary AttendanceSummary `json:"summary"`
}
type Overview struct {
	Labels          Labels                `json:"labels"`
	AbsentStudents  int                   `json:"absentStudents"`
	LateStudents    int                   `json:"lateStudents"`
	PendingStudents int                   `json:"pendingStudents"`
	Query           OverviewQuery         `json:"query"`
	Students        int                   `json:"students"`
	Sessions        int                   `json:"sessions"`
	Summary         AttendanceSummary     `json:"summary"`
	Rows            Page[OverviewStudent] `json:"rows"`
	CanExport       bool                  `json:"canExport"`
	AssignedOnly    bool                  `json:"assignedOnly"`
	Timezone        string                `json:"timezone"`
	CheckedAt       string                `json:"checkedAt"`
}

func normalizeOverviewBase(q OverviewQuery) (OverviewQuery, error) {
	v, err := normalize(Query{StartsOn: q.StartsOn, EndsOn: q.EndsOn, YearID: q.YearID, ClassID: q.ClassID, OfferingID: q.OfferingID, Module: q.Module, Search: q.Search, Page: q.Page})
	if err != nil {
		return q, err
	}
	q.Search = strings.TrimSpace(q.Search)
	q.Page = v.Page
	return q, nil
}
func normalizeOverview(q OverviewQuery) (OverviewQuery, error) {
	q, err := normalizeOverviewBase(q)
	if err != nil {
		return q, err
	}
	if q.Module != 0 {
		return q, Invalid
	}
	switch q.Focus {
	case "", "absent", "late", "pending":
	default:
		return q, Invalid
	}
	switch q.Order {
	case "", "name", "absent", "late":
	default:
		return q, Invalid
	}
	return q, nil
}
func (s Service) Overview(ctx context.Context, h []byte, c string, q OverviewQuery, export bool) (Overview, error) {
	q, e := normalizeOverview(q)
	if e != nil {
		return Overview{}, e
	}
	return s.Repository.Overview(ctx, h, c, q, export)
}
func (s Service) OverviewOptions(ctx context.Context, h []byte, c, kind string, q OverviewQuery) (Page[OverviewChoice], error) {
	q, e := normalizeOverview(q)
	if e != nil {
		return Page[OverviewChoice]{}, e
	}
	switch kind {
	case "years", "classes", "courses":
	default:
		return Page[OverviewChoice]{}, Invalid
	}
	return s.Repository.OverviewOptions(ctx, h, c, kind, q, false)
}
