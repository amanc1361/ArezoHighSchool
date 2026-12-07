package calendar

import (
	"testing"
)

func TestUnambiguousLocalTime(t *testing.T) {
	for _, tc := range []struct {
		date, zone string
		minute     int
		ok         bool
	}{{"2080-01-01", "Asia/Tehran", 480, true}, {"2026-03-08", "America/New_York", 150, false}, {"2026-11-01", "America/New_York", 90, false}, {"2080-01-01", "UTC", 1440, true}} {
		v, e := LocalInstant(tc.date, tc.minute, tc.zone)
		if (e == nil) != tc.ok {
			t.Fatal(tc, v, e)
		}
	}
}
