package scheduling

import "testing"

func TestAvailabilityCoverage(t *testing.T) {
	ranges := []Interval{{600, 660}, {480, 540}, {540, 600}}
	if !Covers(ranges, Interval{500, 650}) {
		t.Fatal("touching ranges must cover a continuous lesson")
	}
	if Covers([]Interval{{480, 540}, {541, 600}}, Interval{500, 560}) {
		t.Fatal("one minute gap accepted")
	}
	if Covers(ranges, Interval{660, 661}) {
		t.Fatal("end boundary accepted")
	}
	if Covers(ranges, Interval{600, 600}) {
		t.Fatal("empty lesson accepted")
	}
}
