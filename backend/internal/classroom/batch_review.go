package classroom

import (
	"arezo/internal/access"
	"context"
	"sort"
)

// BatchReview uses the same activity locks, version checks, audit and command
// receipt as the individual review route. Every mark commits or none does.
func (s Postgres) BatchReview(ctx context.Context, h []byte, c, off string, v BatchReviewCommand) (out Result, result error) {
	defer func() { result = mutationError(result) }()
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	ids := map[string]bool{}
	for _, m := range v.Marks {
		ids[m.ActivityID] = true
	}
	ordered := make([]string, 0, len(ids))
	for id := range ids {
		ordered = append(ordered, id)
	}
	sort.Strings(ordered)
	for _, id := range ordered {
		if e = lock(ctx, tx, c, id); e != nil {
			return out, e
		}
	}
	a, e := authorize(ctx, tx, h, c)
	if e != nil {
		return out, e
	}
	course, e := loadCourse(ctx, tx, c, off, a)
	if e != nil {
		return out, e
	}
	if !course.Staff || (v.Action == "grade" && !course.CanGrade) || (v.Action == "release" && !course.CanRelease) {
		return out, access.Denied
	}
	prior, hash, e := commandPrior(ctx, tx, c, a, "register/"+off, v)
	if e != nil {
		return out, e
	}
	if prior != nil {
		return *prior, nil
	}
	activities := map[string]Activity{}
	for _, id := range ordered {
		activity, _, err := loadActivity(ctx, tx, c, id, a)
		if err != nil {
			return out, err
		}
		if activity.OfferingID != off {
			return out, access.Denied
		}
		activities[id] = activity
	}
	for _, m := range v.Marks {
		_, e = reviewInTransaction(ctx, tx, c, m.ActivityID, m.AccountID, a, activities[m.ActivityID], ReviewCommand{
			RequestID: v.RequestID, Action: v.Action, Reason: v.Reason, ExpectedRevision: m.ExpectedRevision,
			SubmissionVersion: m.SubmissionVersion, Status: m.Status, Score: m.Score, Feedback: m.Feedback,
		})
		if e != nil {
			return out, e
		}
	}
	out = Result{ID: off, Revision: len(v.Marks)}
	return out, finish(ctx, tx, c, a, v.RequestID, hash, out)
}
