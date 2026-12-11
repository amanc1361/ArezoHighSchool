package marking

import (
	"testing"
	"time"
)

func TestAttemptSelectionDoesNotReplaceUnpublishedLatest(t *testing.T) {
	score := int64(150)
	now := time.Now()
	rows := []AttemptResult{{ID: "old", Number: 1, SubmittedAt: now.Add(-time.Hour), Available: true, Score100: &score, Points100: 200}, {ID: "new", Number: 2, SubmittedAt: now}}
	if p := chooseAttemptResult("latest", rows); p != nil {
		t.Fatal("fell back to older publication")
	}
	if p := chooseAttemptResult("best", rows); p == nil || p.ID != "old" {
		t.Fatal(p)
	}
}
func TestAttemptSelectionUsesExactRelativeScoresAndStableTies(t *testing.T) {
	now := time.Now()
	one, two, zero, negative := int64(1), int64(2), int64(0), int64(-20)
	rows := []AttemptResult{{ID: "old", Number: 1, SubmittedAt: now.Add(-time.Hour), Available: true, Score100: &one, Points100: 3}, {ID: "new", Number: 2, SubmittedAt: now, Available: true, Score100: &two, Points100: 6}}
	if p := chooseAttemptResult("best", rows); p == nil || p.ID != "new" {
		t.Fatal("equal relative grades", p)
	}
	rows = append(rows, AttemptResult{ID: "negative", Number: 3, SubmittedAt: now.Add(time.Hour), Available: true, Score100: &negative, Points100: 100})
	if p := chooseAttemptResult("latest", rows); p == nil || *p.Score100 != -20 {
		t.Fatal("negative latest lost", p)
	}
	rows = append(rows, AttemptResult{ID: "zero", Number: 4, SubmittedAt: now.Add(2 * time.Hour), Available: true, Score100: &zero, Points100: 100})
	if p := chooseAttemptResult("latest", rows); p == nil || *p.Score100 != 0 {
		t.Fatal("zero lost", p)
	}
	rows = []AttemptResult{{ID: "a", Number: 1, SubmittedAt: now, Available: true, Score100: &one, Points100: 3}, {ID: "b", Number: 1, SubmittedAt: now, Available: true, Score100: &two, Points100: 6}}
	if p := chooseAttemptResult("best", rows); p == nil || p.ID != "b" {
		t.Fatal("identity tie order", p)
	}
}
