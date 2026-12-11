package reports

import (
	"math"
	"testing"
)

func TestInsightAggregationWeightsEachPublishedResultAndPreservesMissing(t *testing.T) {
	n := func(v float64) *float64 { return &v }
	base := Insights{Query: InsightQuery{Source: "exams"}, Minimum: 10}
	all := []insightObservation{}
	for i := 0; i < 10; i++ {
		all = append(all, insightObservation{person: "a", name: "الف", id: "examA", title: "آزمون الف", day: "2026-12-01", class: "c1", classTitle: "کلاس۱", track: "t1", trackTitle: "رشته۱", score: n(100)})
	}
	all = append(all, insightObservation{person: "b", name: "ب", id: "examB", title: "آزمون ب", day: "2026-12-02", class: "c2", classTitle: "کلاس۲", track: "t2", trackTitle: "رشته۲", score: n(0)}, insightObservation{person: "b", id: "examC", day: "2026-12-03", score: nil}, insightObservation{person: "b", id: "examD", day: "2026-12-04", score: n(-20)})
	out := aggregateInsights(base, all)
	if out.Total != 13 || out.Scored != 12 || out.Pending != 1 || out.Students != 2 || out.Unclassified != 2 || out.Mean == nil || math.Abs(*out.Mean-980.0/12) > 1e-10 {
		t.Fatalf("invalid aggregate: %+v", out)
	}
	if len(out.Classes) != 3 || out.Classes[2].Value != nil {
		t.Fatalf("small class received a mean: %+v", out.Classes)
	}
	counts := 0
	for _, p := range out.Bands {
		counts += p.Count
	}
	if counts != 12 || out.Bands[0].Count != 1 || out.Bands[1].Count != 1 {
		t.Fatalf("bands: %+v", out.Bands)
	}
	base.Query.Student = "b"
	out = aggregateInsights(base, all)
	if out.Total != 3 || out.Minimum != 1 || out.Mean == nil || *out.Mean != -10 {
		t.Fatalf("personal denominator: %+v", out)
	}
	base.Query.Student = ""
	base.Query.TrackID = "t1"
	out = aggregateInsights(base, all)
	if out.Total != 10 || out.Students != 1 || len(out.StudentOptions) != 1 {
		t.Fatalf("track scope: %+v", out)
	}
	base.Query.TrackID = ""
	base.Query.ClassID = "c2"
	out = aggregateInsights(base, all)
	if out.Total != 1 || out.Mean != nil || len(out.StudentOptions) != 1 {
		t.Fatalf("class scope: %+v", out)
	}
}
func TestInsightWeeksKeepUnscoredGapsAndSingleStudentZeros(t *testing.T) {
	zero := 0.0
	base := Insights{Minimum: 10, Query: InsightQuery{Source: "learning", StartsOn: "2026-11-21", EndsOn: "2026-12-11", Student: "a"}}
	out := aggregateInsights(base, []insightObservation{{person: "a", id: "x", day: "2026-11-21", score: &zero}, {person: "a", id: "y", day: "2026-12-11"}})
	if len(out.Trend) != 3 || out.Trend[0].Value == nil || *out.Trend[0].Value != 0 || out.Trend[1].Value != nil || out.Trend[1].Total != 0 || out.Trend[2].Count != 0 {
		t.Fatalf("weekly gaps: %+v", out.Trend)
	}
}
func TestInsightQueryRejectsInvalidOrUnboundedQueries(t *testing.T) {
	for _, q := range []InsightQuery{{Source: "private"}, {StartsOn: "2026-12-11"}, {StartsOn: "2026-12-11", EndsOn: "2025-12-11"}, {StartsOn: "2025-01-01", EndsOn: "2026-01-02"}, {ClassID: "unknown"}} {
		if _, e := normalizeInsight(q); e != Invalid {
			t.Fatalf("accepted %+v", q)
		}
	}
}
