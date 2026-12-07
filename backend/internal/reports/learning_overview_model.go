package reports

import (
	"context"
)

type LearningOverviewStudent struct {
	Student string          `json:"student"`
	Name    string          `json:"name"`
	Summary LearningSummary `json:"summary"`
}
type LearningOverview struct {
	Labels             Labels                        `json:"labels"`
	Query              OverviewQuery                 `json:"query"`
	Students           int                           `json:"students"`
	Activities         int                           `json:"activities"`
	MissingStudents    int                           `json:"missingStudents"`
	OverdueStudents    int                           `json:"overdueStudents"`
	UnreleasedStudents int                           `json:"unreleasedStudents"`
	LateStudents       int                           `json:"lateStudents"`
	ScoredStudents     int                           `json:"scoredStudents"`
	Summary            LearningSummary               `json:"summary"`
	Rows               Page[LearningOverviewStudent] `json:"rows"`
	CanExport          bool                          `json:"canExport"`
	AssignedOnly       bool                          `json:"assignedOnly"`
	Timezone           string                        `json:"timezone"`
	CheckedAt          string                        `json:"checkedAt"`
}

func normalizeLearningOverview(q OverviewQuery) (OverviewQuery, error) {
	q, err := normalizeOverviewBase(q)
	if err != nil {
		return q, err
	}
	if q.Module != 0 && q.OfferingID == "" {
		return q, Invalid
	}
	switch q.Focus {
	case "", "missing", "overdue", "unreleased", "late", "scored":
	default:
		return q, Invalid
	}
	switch q.Order {
	case "", "name", "missing", "overdue", "unreleased":
	default:
		return q, Invalid
	}
	return q, nil
}
func (s Service) LearningOverview(ctx context.Context, h []byte, c string, q OverviewQuery, export bool) (LearningOverview, error) {
	q, e := normalizeLearningOverview(q)
	if e != nil {
		return LearningOverview{}, e
	}
	return s.Repository.LearningOverview(ctx, h, c, q, export)
}
func (s Service) LearningOverviewOptions(ctx context.Context, h []byte, c, kind string, q OverviewQuery) (Page[OverviewChoice], error) {
	q, e := normalizeLearningOverview(q)
	if e != nil {
		return Page[OverviewChoice]{}, e
	}
	switch kind {
	case "years", "classes", "courses":
	default:
		return Page[OverviewChoice]{}, Invalid
	}
	return s.Repository.OverviewOptions(ctx, h, c, kind, q, true)
}
