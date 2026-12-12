package weekly

import (
	"arezo/internal/timetable"
	"context"
	"encoding/json"
	"errors"
	"testing"
)

func TestReplansWeightsPinnedEntriesAndCompleteAssignments(t *testing.T) {
	pattern := timetable.Record{Input: timetable.Input{Shifts: []timetable.Shift{{ID: "shift"}}, Slots: []timetable.Slot{
		{ID: "a", Weekday: 6, ShiftID: "shift", Kind: "teaching", StartMinute: 480, EndMinute: 540},
		{ID: "b", Weekday: 6, ShiftID: "shift", Kind: "teaching", StartMinute: 540, EndMinute: 600},
		{ID: "c", Weekday: 6, ShiftID: "shift", Kind: "teaching", StartMinute: 600, EndMinute: 660},
		{ID: "d", Weekday: 0, ShiftID: "shift", Kind: "teaching", StartMinute: 480, EndMinute: 540},
	}}}
	record := Record{Pattern: pattern, Input: Input{Entries: []Entry{
		{ID: "pin", ClassID: "B", SlotIDs: []string{"a"}},
		{ID: "one", ClassID: "A", SlotIDs: []string{"b"}},
		{ID: "two", ClassID: "A", SlotIDs: []string{"c"}},
	}}}
	accept := func(trial Record) ([]Issue, error) {
		used := map[string]bool{}
		pinned := false
		for _, e := range trial.Entries {
			if e.ID == "pin" {
				pinned = slotSetKey(e.SlotIDs) == "a"
			}
			for _, id := range e.SlotIDs {
				if used[id] {
					return []Issue{{Code: "overlap"}}, nil
				}
				used[id] = true
			}
		}
		if !pinned {
			t.Fatal("pinned entry lost")
		}
		return nil, nil
	}
	before, _ := json.Marshal(record)
	keep, err := searchReplans(context.Background(), record, []string{"one", "two"}, PreferenceWeights{KeepTimes: 10}, accept)
	if err != nil || len(keep.Items) != 3 || keep.Items[0].Metrics.Moved != 0 || keep.Items[0].Cost != 0 || keep.Limited || keep.Pinned != 1 {
		t.Fatal(keep, err)
	}
	spread, err := searchReplans(context.Background(), record, []string{"two", "one"}, PreferenceWeights{SpreadDays: 10}, accept)
	if err != nil || spread.Items[0].Metrics.ImbalanceMinutes != 60 || spread.Items[0].Metrics.Moved == 0 || spread.Items[0].Cost != 600 {
		t.Fatal(spread, err)
	}
	for _, proposal := range spread.Items {
		if len(proposal.Entries) != 2 {
			t.Fatal("partial proposal")
		}
		trial := record
		trial.Entries = append([]Entry{record.Entries[0]}, proposal.Entries...)
		if issues, e := accept(trial); e != nil || len(issues) > 0 {
			t.Fatal(proposal)
		}
	}
	after, _ := json.Marshal(record)
	if string(before) != string(after) {
		t.Fatal("input mutation")
	}
	// One real unused teaching bell, while an explicit break must not count.
	gapRecord := record
	gapRecord.Entries = []Entry{{ID: "one", ClassID: "A", SlotIDs: []string{"a"}}, {ID: "two", ClassID: "A", SlotIDs: []string{"c"}}}
	metrics, err := measurePlan(gapRecord, gapRecord.Entries)
	if err != nil || metrics.GapMinutes != 60 || metrics.ImbalanceMinutes != 120 {
		t.Fatal(metrics, err)
	}
	gapRecord.Pattern.Slots = append([]timetable.Slot{}, pattern.Slots...)
	gapRecord.Pattern.Slots[1].Kind = "break"
	metrics, err = measurePlan(gapRecord, gapRecord.Entries)
	if err != nil || metrics.GapMinutes != 0 {
		t.Fatal("break treated as idle teaching", metrics, err)
	}
	repeat, err := searchReplans(context.Background(), record, []string{"two", "one"}, PreferenceWeights{KeepTimes: 10}, accept)
	x, _ := json.Marshal(keep.Items)
	y, _ := json.Marshal(repeat.Items)
	if err != nil || string(x) != string(y) {
		t.Fatal("selection order changed ranking")
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, err = searchReplans(ctx, record, []string{"one"}, PreferenceWeights{KeepTimes: 1}, accept); !errors.Is(err, context.Canceled) {
		t.Fatal(err)
	}
}
func TestReplansBoundsAndNoFeasibilityClaim(t *testing.T) {
	pattern := timetable.Record{Input: timetable.Input{Shifts: []timetable.Shift{{ID: "s"}}}}
	for n := 0; n < 10; n++ {
		pattern.Slots = append(pattern.Slots, timetable.Slot{ID: string(rune('a' + n)), Weekday: 6, ShiftID: "s", Kind: "teaching", StartMinute: 480 + n*10, EndMinute: 490 + n*10})
	}
	r := Record{Pattern: pattern, Input: Input{Entries: []Entry{{ID: "1", ClassID: "A", SlotIDs: []string{"a"}}, {ID: "2", ClassID: "B", SlotIDs: []string{"b"}}, {ID: "3", ClassID: "C", SlotIDs: []string{"c"}}}}}
	value, err := searchReplans(context.Background(), r, []string{"1", "2", "3"}, PreferenceWeights{KeepTimes: 1}, func(Record) ([]Issue, error) { return nil, nil })
	if err != nil || value.Checked != ReplanChecks || !value.Limited || len(value.Items) != 3 || value.Evaluated == 0 {
		t.Fatal(value, err)
	}
	blocked, err := searchReplans(context.Background(), r, []string{"1"}, PreferenceWeights{KeepTimes: 1}, func(Record) ([]Issue, error) { return []Issue{{Code: "pinned", Message: "fixed conflict"}}, nil })
	if err != nil || len(blocked.Items) != 0 || blocked.Checked != 0 || len(blocked.Blockers) != 1 {
		t.Fatal(blocked, err)
	}
}
