package marking

import (
	"arezo/internal/exams"
	"arezo/internal/questions/questiontype"
	"encoding/json"
	"testing"
)

func TestScoreBandBoundaries(t *testing.T) {
	for _, tc := range []struct {
		score, points int64
		band          int
	}{{-1, 400, 0}, {0, 400, 1}, {99, 400, 1}, {100, 400, 2}, {199, 400, 2}, {200, 400, 3}, {299, 400, 3}, {300, 400, 4}, {400, 400, 4}, {401, 400, 5}, {1, 3, 2}, {2, 3, 3}} {
		if got := scoreBand(tc.score, tc.points); got != tc.band {
			t.Fatalf("%d/%d got %d want %d", tc.score, tc.points, got, tc.band)
		}
	}
}
func TestOptionDistributionUsesStableIDsAndNoKey(t *testing.T) {
	q := exams.Question{Kind: questiontype.MultipleChoice, Body: json.RawMessage(`{"options":[{"id":"b","text":"دوم"},{"id":"a","text":"اول"}],"fixedOrder":false}`)}
	options := optionDistribution(q)
	for n := 0; n < 10; n++ {
		countOptions(options, json.RawMessage(`{"selected":["a","b","a","unknown"]}`))
	}
	if options[0].ID != "b" || options[0].Count != 10 || options[1].Count != 10 {
		t.Fatal(options)
	}
	optionPercentages(options, 10)
	if *options[0].Percent != 100 || *options[1].Percent != 100 {
		t.Fatal("multiple selections may sum above 100", options)
	}
	small := optionDistribution(q)
	countOptions(small, json.RawMessage(`{"selected":["a"]}`))
	optionPercentages(small, 1)
	if small[1].Percent != nil || small[1].Count != 1 {
		t.Fatal(small)
	}
	q.Kind = questiontype.Essay
	if len(optionDistribution(q)) != 0 {
		t.Fatal("manual question has no option distribution")
	}
	legacy := normalizedQuestion(exams.Question{Choices: []string{"قدیمی اول", "قدیمی دوم"}})
	old := optionDistribution(legacy)
	countOptions(old, json.RawMessage(`{"selected":["legacy-1"]}`))
	if old[0].Count != 0 || old[1].Count != 1 {
		t.Fatal(old)
	}
}
