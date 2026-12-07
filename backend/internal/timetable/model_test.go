package timetable

import "testing"

func fixture() Input {
	return Input{YearID: "10000000-0000-0000-0000-000000000001", PeriodID: "10000000-0000-0000-0000-000000000002", Title: "الگو", StartsOn: "2080-01-01", EndsOn: "2080-12-31", Active: true, Shifts: []Shift{{ID: "10000000-0000-0000-0000-000000000003", Title: "صبح"}}, Slots: []Slot{{ID: "10000000-0000-0000-0000-000000000004", ShiftID: "10000000-0000-0000-0000-000000000003", Weekday: 6, Title: "اول", Kind: "teaching", StartMinute: 480, EndMinute: 540}, {ID: "10000000-0000-0000-0000-000000000005", ShiftID: "10000000-0000-0000-0000-000000000003", Weekday: 6, Title: "استراحت", Kind: "break", StartMinute: 540, EndMinute: 555}}}
}
func TestBellIntervals(t *testing.T) {
	for _, tc := range []struct {
		name   string
		change func(*Input)
		valid  bool
	}{
		{"adjacent intervals", func(*Input) {}, true},
		{"overlapping break", func(v *Input) { v.Slots[1].StartMinute = 539 }, false},
		{"independent days", func(v *Input) { v.Slots[1].Weekday = 0; v.Slots[1].Kind = "teaching"; v.Slots[1].StartMinute = 480 }, true},
		{"break alone is not workday", func(v *Input) { v.Slots[1].Weekday = 0 }, false},
		{"midnight end", func(v *Input) { v.Slots[1].EndMinute = 1440 }, true},
		{"negative minute", func(v *Input) { v.Slots[0].StartMinute = -1 }, false},
		{"empty interval", func(v *Input) { v.Slots[0].EndMinute = 480 }, false},
		{"duplicate id", func(v *Input) { v.Slots[1].ID = v.Slots[0].ID }, false},
		{"unknown shift", func(v *Input) { v.Slots[0].ShiftID = v.YearID }, false},
		{"duplicate label", func(v *Input) { v.Slots[1].Title = v.Slots[0].Title }, false},
		{"invalid weekday", func(v *Input) { v.Slots[0].Weekday = 7 }, false},
		{"unconfigured shift", func(v *Input) { v.Shifts = append(v.Shifts, Shift{ID: v.YearID, Title: "عصر"}) }, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			v := fixture()
			tc.change(&v)
			if e := Validate(&v); (e == nil) != tc.valid {
				t.Fatal(e)
			}
		})
	}
}
