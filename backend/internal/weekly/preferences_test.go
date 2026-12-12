package weekly

import (
	"arezo/internal/education"
	"arezo/internal/timetable"
	"context"
	"testing"
)

func TestTeacherPreferencesSoftRanking(t *testing.T) {
	pattern := timetable.Record{Input: timetable.Input{Shifts: []timetable.Shift{{ID: "shift"}}, Slots: []timetable.Slot{
		{ID: "sat", Weekday: 6, ShiftID: "shift", Kind: "teaching", StartMinute: 480, EndMinute: 540},
		{ID: "break", Weekday: 6, ShiftID: "shift", Kind: "break", StartMinute: 540, EndMinute: 555},
		{ID: "sun", Weekday: 0, ShiftID: "shift", Kind: "teaching", StartMinute: 480, EndMinute: 540},
	}}}
	record := Record{Pattern: pattern, Input: Input{Entries: []Entry{{ID: "one", ClassID: "class", SlotIDs: []string{"sat"}, InstructorIDs: []string{"a", "b", "unconfigured"}}}}, preferences: instructorPreferences{
		"a": {{Day: 0, TimeRange: education.TimeRange{Start: 480, End: 510}}, {Day: 0, TimeRange: education.TimeRange{Start: 500, End: 520}}},
		"b": {{Day: 1, TimeRange: education.TimeRange{Start: 480, End: 540}}},
	}}
	if got := preferenceMinutes(record, record.Entries); got != 80 {
		t.Fatal("union, Saturday and co-teacher minutes", got)
	}
	entry := record.Entries[0]
	entry.SlotIDs = []string{"sat", "break"}
	if got := preferenceMinutes(record, []Entry{entry}); got != 80 {
		t.Fatal("break counted", got)
	}
	record.preferences = instructorPreferences{"a": {{Day: 1, TimeRange: education.TimeRange{Start: 480, End: 540}}}}
	accept := func(Record) ([]Issue, error) { return nil, nil }
	result, e := searchReplans(context.Background(), record, []string{"one"}, PreferenceWeights{TeacherPreferences: 10}, accept)
	if e != nil || len(result.Items) != 2 || result.Items[0].Entries[0].SlotIDs[0] != "sun" || result.Items[0].Cost != 0 || result.Items[1].Cost != 600 || result.PreferenceInstructors != 1 {
		t.Fatal(result, e)
	}
	// A preferred window rejected by the hard checker must never appear.
	result, e = searchReplans(context.Background(), record, []string{"one"}, PreferenceWeights{TeacherPreferences: 10}, func(r Record) ([]Issue, error) {
		for _, e := range r.Entries {
			if slotSetKey(e.SlotIDs) == "sun" {
				return []Issue{{Code: "unavailable"}}, nil
			}
		}
		return nil, nil
	})
	if e != nil || len(result.Items) != 1 || result.Items[0].Entries[0].SlotIDs[0] != "sat" {
		t.Fatal("soft preference bypassed hard checker", result, e)
	}
	if got := weightedCost(PlanMetrics{PreferenceMinutes: 90, MovedMinutes: 60}, PreferenceWeights{KeepTimes: 2}); got != 120 {
		t.Fatal("omitted preference weight changed legacy cost", got)
	}
	record.preferences = nil
	if preferenceMinutes(record, record.Entries) != 0 {
		t.Fatal("unconfigured must be neutral")
	}
}
