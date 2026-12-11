package marking

import (
	"math"
	"testing"
)

func closeMetric(t *testing.T, p *float64, want float64) {
	t.Helper()
	if p == nil || math.Abs(*p-want) > 1e-10 {
		t.Fatalf("got %v want %.12f", p, want)
	}
}
func TestRawAlphaAndCorrectedItemRest(t *testing.T) {
	p := newPsychometricMoments(3)
	for n := 1; n <= 32; n++ {
		x := float64(n)
		p.add([]float64{x, 2 * x, 3 * x})
	}
	r, items := p.finish()
	if r.Sample != 32 || r.Status != "available" {
		t.Fatal(r)
	}
	// Unequal item weights: raw alpha = (3/2)*(1-14/36), not standardized alpha 1.
	closeMetric(t, r.Alpha, 11.0/12)
	for _, d := range items {
		closeMetric(t, d.Correlation, 1)
	}
	equal := newPsychometricMoments(3)
	for n := 1; n <= 30; n++ {
		x := float64(n)
		equal.add([]float64{x, x, x})
	}
	r, _ = equal.finish()
	closeMetric(t, r.Alpha, 1)
}
func TestPsychometricUndefinedAndNegativeStates(t *testing.T) {
	small := newPsychometricMoments(2)
	for n := 1; n < 30; n++ {
		small.add([]float64{float64(n), float64(n)})
	}
	r, d := small.finish()
	if r.Alpha != nil || r.Status != "insufficient_sample" || d[0].Correlation != nil {
		t.Fatal(r, d)
	}
	single := newPsychometricMoments(1)
	for n := 1; n <= 30; n++ {
		single.add([]float64{float64(n)})
	}
	r, d = single.finish()
	if r.Status != "too_few_questions" || r.Alpha != nil || d[0].Status != "too_few_questions" {
		t.Fatal(r, d)
	}
	constant := newPsychometricMoments(2)
	zeroAlpha := newPsychometricMoments(2)
	opposite := newPsychometricMoments(2)
	negative := newPsychometricMoments(3)
	for n := 1; n <= 30; n++ {
		x := float64(n)
		constant.add([]float64{5, 10})
		zeroAlpha.add([]float64{x, 5})
		opposite.add([]float64{x, -x})
		negative.add([]float64{x, x, -x})
	}
	r, d = constant.finish()
	if r.Alpha != nil || r.Status != "constant_total" || d[0].Status != "constant_item" {
		t.Fatal(r, d)
	}
	r, d = zeroAlpha.finish()
	closeMetric(t, r.Alpha, 0)
	if d[0].Status != "constant_rest" || d[1].Status != "constant_item" {
		t.Fatal(d)
	}
	r, d = opposite.finish()
	if r.Alpha != nil || r.Status != "constant_total" {
		t.Fatal(r)
	}
	closeMetric(t, d[0].Correlation, -1)
	r, d = negative.finish()
	closeMetric(t, r.Alpha, -3)
	closeMetric(t, d[2].Correlation, -1)
	if d[0].Correlation != nil || d[0].Status != "constant_rest" {
		t.Fatal(d)
	}
}
func TestPublishedScoreVectorsMustMatchFrozenVersionsAndTotals(t *testing.T) {
	expected := []psychometricQuestion{{ID: "a", Version: 1, Points: 100}, {ID: "b", Version: 2, Points: 200}}
	snapshots := []psychometricQuestion{{ID: "b", Version: 2}, {ID: "a", Version: 1}}
	x, y := int64(-25), int64(100)
	items := []publishedItemScore{{ID: "b", Score: &y, Points: 200}, {ID: "a", Score: &x, Points: 100}}
	vector, ok := completeScoreVector(expected, snapshots, items, 75, 300)
	if !ok || vector[0] != -25 || vector[1] != 100 {
		t.Fatal(vector, ok)
	}
	snapshots[0].Version = 1
	if _, ok = completeScoreVector(expected, snapshots, items, 75, 300); ok {
		t.Fatal("mixed question versions")
	}
	snapshots[0].Version = 2
	items[0].ID = "a"
	if _, ok = completeScoreVector(expected, snapshots, items, 75, 300); ok {
		t.Fatal("duplicate score rows")
	}
	items[0].ID = "b"
	if _, ok = completeScoreVector(expected, snapshots, items, 76, 300); ok {
		t.Fatal("inconsistent published total")
	}
	if _, ok = completeScoreVector(expected, snapshots, items, 75, 301); ok {
		t.Fatal("inconsistent published weight")
	}
	items[0].Score = nil
	if _, ok = completeScoreVector(expected, snapshots, items, 75, 300); ok {
		t.Fatal("missing scores imputed")
	}
}
