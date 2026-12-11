package exams

import (
	"arezo/internal/questions"
	"arezo/internal/questions/questiontype"
	"encoding/json"
	"reflect"
	"testing"
	"time"
)

func TestIndividualWindowAndResults(t *testing.T) {
	loc, _ := time.LoadLocation("Asia/Tehran")
	parse := func(s string) time.Time { v, _ := time.ParseInLocation("2006-01-02T15:04", s, loc); return v }
	p := Content{OpensLocal: "2026-12-10T09:00", ClosesLocal: "2026-12-10T10:00", Minutes: 30, Rules: &Rules{Attempts: 1, Backtracking: false, ResultMode: "after_due", Exceptions: []Exception{{Username: "extra", OpensLocal: "2026-12-10T09:00", ClosesLocal: "2026-12-10T11:00", Minutes: 60, Attempts: 2}}}}
	now := parse("2026-12-10T09:45")
	due, e := Window(p, "normal", loc, time.Time{}, 0, now)
	if e != nil || !due.Equal(parse("2026-12-10T10:00")) {
		t.Fatal(due, e)
	}
	if _, e = Window(p, "normal", loc, time.Time{}, 1, now); e == nil {
		t.Fatal("exhausted attempts")
	}
	due, e = Window(p, "extra", loc, time.Time{}, 1, now)
	if e != nil || !due.Equal(parse("2026-12-10T10:45")) {
		t.Fatal(due, e)
	}
	if _, e = Window(p, "extra", loc, parse("2026-12-10T09:00"), 0, parse("2026-12-10T10:01")); e == nil {
		t.Fatal("expired duration")
	}
	if CanNavigate(p.Rules, 3, 2) || !CanNavigate(p.Rules, 3, 4) {
		t.Fatal("backtracking")
	}
	if ResultAvailable(p, loc, parse("2026-12-10T10:30"), true, false) || ResultAvailable(p, loc, parse("2026-12-10T11:01"), false, false) || !ResultAvailable(p, loc, parse("2026-12-10T11:01"), true, false) {
		t.Fatal("result before last due or before marking")
	}
}
func TestStablePresentationAndPrivateSeparation(t *testing.T) {
	ref := &questions.SharedReference{ID: "group", Version: 1}
	p := Content{Questions: []Selection{{"a", 1}, {"b", 1}, {"c", 1}}, Rules: &Rules{ShuffleQuestions: true, ShuffleOptions: true}}
	qs := []Question{{ID: "a", Version: 1, Reference: ref, Kind: questiontype.SingleChoice, Body: json.RawMessage(`{"options":[{"id":"one","text":"الف"},{"id":"two","text":"ب"}],"fixedOrder":true}`), FixedOptions: true, Choices: []string{"الف", "ب"}}, {ID: "b", Version: 1, Reference: ref, Choices: []string{"۱", "۲"}}, {ID: "c", Version: 1, Choices: []string{"x", "y"}}}
	before, _ := json.Marshal(qs)
	out, e := Presentation(p, qs, "saved-seed")
	if e != nil {
		t.Fatal(e)
	}
	again, e := Presentation(p, qs, "saved-seed")
	if e != nil || !reflect.DeepEqual(out, again) {
		t.Fatal("unstable")
	}
	after, _ := json.Marshal(qs)
	if string(before) != string(after) {
		t.Fatal("mutated source")
	}
	at := map[string]int{}
	for i, q := range out {
		at[q.ID] = i
		if q.ID == "a" && !reflect.DeepEqual(q.Choices, qs[0].Choices) {
			t.Fatal("fixed options moved")
		}
	}
	if at["b"] != at["a"]+1 {
		t.Fatal("reference split", at)
	}
}
func TestManualPendingNeverBecomesZero(t *testing.T) {
	p := Scoring{Version: 1, Method: "penalty", Wrong100: -25, Blank100: -10}
	pending := questiontype.Result{State: "pending"}
	if ApplyMarking(p, pending, false).Score100 != nil {
		t.Fatal("pending became a score")
	}
	zero := 0
	r := ApplyMarking(p, questiontype.Result{State: "scored", Score100: &zero}, true)
	if *r.Score100 != -25 || zero != 0 {
		t.Fatal("penalty or mutation")
	}
}

func TestPresentationRejectsSubstitutedSnapshots(t *testing.T) {
	p := Content{Questions: []Selection{{"a", 1}, {"b", 2}}}
	for name, snapshots := range map[string][]Question{
		"foreign question": {{ID: "a", Version: 1}, {ID: "other", Version: 2}},
		"wrong version":    {{ID: "a", Version: 1}, {ID: "b", Version: 1}},
		"duplicate":        {{ID: "a", Version: 1}, {ID: "a", Version: 1}},
	} {
		t.Run(name, func(t *testing.T) {
			if _, err := Presentation(p, snapshots, "seed"); err != Invalid {
				t.Fatalf("substituted snapshots accepted: %v", err)
			}
		})
	}
	out, err := Presentation(p, []Question{{ID: "b", Version: 2}, {ID: "a", Version: 1}}, "seed")
	if err != nil || len(out) != 2 || out[0].ID != "a" || out[1].ID != "b" {
		t.Fatal("frozen question order lost", out, err)
	}
}

func TestResultSelectionPolicyDefaultsAndValidation(t *testing.T) {
	if EffectiveResultSelection(Content{}) != "latest" {
		t.Fatal("legacy default")
	}
	p := Content{Rules: &Rules{Attempts: 2, ResultMode: "manual"}}
	if !validBuilder(p) || EffectiveResultSelection(p) != "latest" {
		t.Fatal("legacy rules")
	}
	p.Rules.ResultSelection = "best"
	if !validBuilder(p) || EffectiveResultSelection(p) != "best" {
		t.Fatal("best policy")
	}
	p.Rules.ResultSelection = "invented"
	if validBuilder(p) {
		t.Fatal("accepted unknown result policy")
	}
}
