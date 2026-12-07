package scheduling

import "testing"

func TestWorkshopResources(t *testing.T) {
	workshop := Space{ID: "workshop", KindID: "design", Capacity: 18, Active: true, Equipment: []Equipment{{ID: "easel", Count: 18}, {ID: "light-table", Count: 1}}}
	need := Requirements{Participants: 18, KindID: "design", Equipment: []Equipment{{ID: "easel", Count: 18}, {ID: "light-table", Count: 1}}}
	if b := CheckSpace(workshop, need); len(b) != 0 {
		t.Fatal(b)
	}
	need.Participants = 19
	need.Equipment = append(need.Equipment, Equipment{ID: "light-table", Count: 1})
	b := CheckSpace(workshop, need)
	if len(b) != 2 || b[0].Code != "capacity.insufficient" || b[1].Required != 2 || b[1].Available != 1 {
		t.Fatalf("shortages: %+v", b)
	}
	workshop.Active = false
	workshop.KindID = "photography"
	b = CheckSpace(workshop, need)
	if len(b) != 4 {
		t.Fatalf("all constraints must be reported: %+v", b)
	}
}
func TestResourceReservations(t *testing.T) {
	if Overlaps(Interval{480, 660}, Interval{660, 840}) {
		t.Fatal("adjacent sessions conflict")
	}
	if !Overlaps(Interval{480, 660}, Interval{659, 840}) {
		t.Fatal("overlapping sessions accepted")
	}
	if !Overlaps(Interval{480, 660}, Interval{500, 510}) {
		t.Fatal("contained reservation accepted")
	}
	if Overlaps(Interval{480, 480}, Interval{470, 500}) {
		t.Fatal("empty interval treated as reservation")
	}
}
