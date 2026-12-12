package weekly

import (
	"arezo/internal/timetable"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"reflect"
	"testing"
)

func TestExactDurationPartitionsAndBoundedEnumeration(t *testing.T) {
	p, limited, err := durationPartitions(context.Background(), 180, []int{60, 120, 60}, 6)
	if err != nil || limited || !reflect.DeepEqual(p, [][]int{{120, 60}, {60, 60, 60}}) {
		t.Fatal(p, limited, err)
	}
	p, limited, err = durationPartitions(context.Background(), 65, []int{60, 120}, 6)
	if err != nil || limited || len(p) != 0 {
		t.Fatal(p, limited, err)
	}
	allowed := []int{}
	for n := 1; n < 40; n++ {
		allowed = append(allowed, n)
	}
	p, limited, err = durationPartitions(context.Background(), 120, allowed, 6)
	if err != nil || !limited || len(p) > GoalDurationPlans {
		t.Fatal(len(p), limited, err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, _, err = durationPartitions(ctx, 180, []int{60, 120}, 6); !errors.Is(err, context.Canceled) {
		t.Fatal(err)
	}
}
func TestGoalGenerationExactCoveragePinnedResourcesAndIdentity(t *testing.T) {
	p := timetable.Record{Input: timetable.Input{Shifts: []timetable.Shift{{ID: "s"}}, Slots: []timetable.Slot{
		{ID: "a", Weekday: 6, ShiftID: "s", Kind: "teaching", StartMinute: 480, EndMinute: 540},
		{ID: "b", Weekday: 6, ShiftID: "s", Kind: "teaching", StartMinute: 540, EndMinute: 600},
		{ID: "c", Weekday: 0, ShiftID: "s", Kind: "teaching", StartMinute: 480, EndMinute: 540},
		{ID: "d", Weekday: 0, ShiftID: "s", Kind: "teaching", StartMinute: 540, EndMinute: 600},
		{ID: "e", Weekday: 1, ShiftID: "s", Kind: "teaching", StartMinute: 480, EndMinute: 540},
	}}}
	template := Entry{ID: "old", ClassID: "class", OfferingID: "offer", SpaceID: "room", InstructorIDs: []string{"teacher"}, LessonKind: "practical", SlotIDs: []string{"a"}, Note: "one-time note"}
	r := Record{Pattern: p, Input: Input{Entries: []Entry{template}, Goals: []Goal{{OfferingID: "offer", Minutes: 180}}}}
	counter := 0
	newID := func() (string, error) { counter++; return fmt.Sprintf("00000000-0000-4000-8000-%012d", counter), nil }
	accept := func(trial Record) ([]Issue, error) {
		if len(trial.Entries) == 0 || trial.Entries[0].ID != "old" || slotSetKey(trial.Entries[0].SlotIDs) != "a" {
			t.Fatal("original entry moved")
		}
		occupied := map[string]bool{}
		for _, e := range trial.Entries {
			if e.SpaceID != "room" || e.LessonKind != "practical" || !reflect.DeepEqual(e.InstructorIDs, []string{"teacher"}) {
				t.Fatal("resources changed")
			}
			if e.ID != "old" && e.Note != "" {
				t.Fatal("copied one-time note")
			}
			for _, id := range e.SlotIDs {
				if occupied[id] {
					return []Issue{{Code: "overlap"}}, nil
				}
				occupied[id] = true
			}
		}
		return nil, nil
	}
	before, _ := json.Marshal(r)
	value, err := generateGoals(context.Background(), r, []Entry{template}, map[string][]int{"offer": {60, 120}}, map[string]string{"offer": "کارگاه"}, GoalWeights{CompactDays: 1, SpreadDays: 1}, newID, accept)
	if err != nil || value.Status != "available" || len(value.Items) == 0 || value.Coverage[0].RemainingMinutes != 120 || value.Checked > ReplanChecks {
		t.Fatal(value, err)
	}
	for _, proposal := range value.Items {
		if proposal.AddedMinutes != 120 || proposal.Cost != int64(proposal.GapMinutes+proposal.ImbalanceMinutes) {
			t.Fatal(proposal)
		}
		full := r
		full.Entries = append(append([]Entry{}, r.Entries...), proposal.Entries...)
		if issues, e := accept(full); e != nil || len(issues) > 0 {
			t.Fatal("incomplete or invalid proposal")
		}
		total := 0
		for _, entry := range full.Entries {
			w, e := Resolve(p, entry.SlotIDs)
			if e != nil {
				t.Fatal(e)
			}
			total += w.Minutes
		}
		if total != 180 {
			t.Fatal("goal exceeded", total)
		}
	}
	after, _ := json.Marshal(r)
	if string(before) != string(after) {
		t.Fatal("mutated original")
	}
	covered := r
	covered.Goals = []Goal{{OfferingID: "offer", Minutes: 60}}
	done, err := generateGoals(context.Background(), covered, []Entry{template}, nil, nil, GoalWeights{SpreadDays: 1}, newID, accept)
	if err != nil || done.Status != "no_additions" || len(done.Items) != 0 || done.Checked != 0 {
		t.Fatal(done, err)
	}
	missing := r
	missing.Goals = nil
	needed, err := generateGoals(context.Background(), missing, []Entry{template}, nil, nil, GoalWeights{SpreadDays: 1}, newID, accept)
	if err != nil || needed.Status != "needs_input" || needed.Coverage[0].Status != "goal_missing" {
		t.Fatal(needed, err)
	}
	unmatched := r
	unmatched.Goals = []Goal{{OfferingID: "offer", Minutes: 125}}
	absent, err := generateGoals(context.Background(), unmatched, []Entry{template}, map[string][]int{"offer": {60}}, nil, GoalWeights{SpreadDays: 1}, newID, accept)
	if err != nil || absent.Status != "no_complete_proposal" || absent.Coverage[0].Status != "duration_unmatched" {
		t.Fatal(absent, err)
	}
	blocked, err := generateGoals(context.Background(), r, []Entry{template}, map[string][]int{"offer": {60}}, nil, GoalWeights{SpreadDays: 1}, newID, func(Record) ([]Issue, error) { return []Issue{{Code: "pinned"}}, nil })
	if err != nil || blocked.Status != "blocked" || len(blocked.Items) != 0 || blocked.Checked != 0 {
		t.Fatal(blocked, err)
	}
}

func TestMultipleGoalsNeverReturnPartialCoverage(t *testing.T) {
	pattern := timetable.Record{Input: timetable.Input{Shifts: []timetable.Shift{{ID: "s"}}}}
	for n := 0; n < 5; n++ {
		pattern.Slots = append(pattern.Slots, timetable.Slot{ID: fmt.Sprint(n), ShiftID: "s", Weekday: 6, Kind: "teaching", StartMinute: 480 + n*60, EndMinute: 540 + n*60})
	}
	templates := []Entry{{ID: "a", ClassID: "A", OfferingID: "A", SlotIDs: []string{"0"}}, {ID: "b", ClassID: "B", OfferingID: "B", SlotIDs: []string{"1"}}}
	record := Record{Pattern: pattern, Input: Input{Entries: append([]Entry{}, templates...), Goals: []Goal{{OfferingID: "A", Minutes: 120}, {OfferingID: "B", Minutes: 120}}}}
	next := 0
	newID := func() (string, error) { next++; return fmt.Sprintf("10000000-0000-4000-8000-%012d", next), nil }
	accept := func(candidate Record) ([]Issue, error) {
		used := map[string]bool{}
		for _, e := range candidate.Entries {
			for _, id := range e.SlotIDs {
				if used[id] {
					return []Issue{{Code: "shared.resource"}}, nil
				}
				used[id] = true
			}
		}
		return nil, nil
	}
	incomplete, err := generateGoals(context.Background(), record, templates, map[string][]int{"A": {60}, "B": {90}}, nil, GoalWeights{CompactDays: 1}, newID, accept)
	if err != nil || len(incomplete.Items) != 0 || len(incomplete.Coverage) != 2 || incomplete.Status != "no_complete_proposal" {
		t.Fatal(incomplete, err)
	}
	complete, err := generateGoals(context.Background(), record, templates, map[string][]int{"A": {60}, "B": {60}}, nil, GoalWeights{CompactDays: 1}, newID, accept)
	if err != nil || complete.Status != "available" {
		t.Fatal(complete, err)
	}
	for _, p := range complete.Items {
		if len(p.Entries) != 2 {
			t.Fatal("partial multiple goals")
		}
		counts := map[string]int{}
		for _, e := range p.Entries {
			w, _ := Resolve(pattern, e.SlotIDs)
			counts[e.OfferingID] += w.Minutes
		}
		if counts["A"] != 60 || counts["B"] != 60 {
			t.Fatal(counts)
		}
	}
	tooMany := record
	tooMany.Goals = []Goal{{OfferingID: "A", Minutes: 300}, {OfferingID: "B", Minutes: 300}}
	bounded, err := generateGoals(context.Background(), tooMany, templates, map[string][]int{"A": {60}, "B": {60}}, nil, GoalWeights{CompactDays: 1}, newID, accept)
	if err != nil || len(bounded.Items) != 0 || len(bounded.Blockers) == 0 {
		t.Fatal("combined new-lesson bound", bounded, err)
	}
}
