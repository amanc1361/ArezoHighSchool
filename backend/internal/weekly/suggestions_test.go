package weekly

import (
	"arezo/internal/timetable"
	"reflect"
	"testing"
)

func TestMatchingWindowsPreserveBreaksDurationAndWeekOrder(t *testing.T) {
	p := timetable.Record{Input: timetable.Input{Shifts: []timetable.Shift{{ID: "morning", Title: "صبح"}}, Slots: []timetable.Slot{
		{ID: "s2", ShiftID: "morning", Weekday: 6, Kind: "teaching", StartMinute: 555, EndMinute: 615},
		{ID: "sun", ShiftID: "morning", Weekday: 0, Kind: "teaching", StartMinute: 480, EndMinute: 540},
		{ID: "s1", ShiftID: "morning", Weekday: 6, Kind: "teaching", StartMinute: 480, EndMinute: 540},
		{ID: "break", ShiftID: "morning", Weekday: 6, Kind: "break", StartMinute: 540, EndMinute: 555},
		{ID: "gap", ShiftID: "morning", Weekday: 0, Kind: "teaching", StartMinute: 555, EndMinute: 615},
	}}}
	before := append([]timetable.Slot{}, p.Slots...)
	found := matchingWindows(p, 120)
	if len(found) != 1 || found[0].Weekday != 6 || found[0].Minutes != 120 || found[0].StartMinute != 480 || found[0].EndMinute != 615 || !reflect.DeepEqual(found[0].SlotIDs, []string{"s1", "s2"}) {
		t.Fatal(found)
	}
	single := matchingWindows(p, 60)
	if len(single) != 4 || single[0].Weekday != 6 || single[2].Weekday != 0 {
		t.Fatal(single)
	}
	if len(matchingWindows(p, 0)) != 0 || len(matchingWindows(p, 61)) != 0 {
		t.Fatal("non-fitting duration")
	}
	if !reflect.DeepEqual(before, p.Slots) {
		t.Fatal("modified pinned pattern")
	}
}
