package calendar

import (
	"errors"
	"time"
)

// LocalInstant rejects nonexistent and ambiguous wall times. No DST guess may
// silently move a published school lesson to another instant.
func LocalInstant(date string, minute int, zone string) (time.Time, error) {
	day, e := time.Parse("2006-01-02", date)
	if e != nil || minute < 0 || minute > 1440 {
		return time.Time{}, errors.New("invalid local time")
	}
	loc, e := time.LoadLocation(zone)
	if e != nil {
		return time.Time{}, e
	}
	nominal := day.Add(time.Duration(minute) * time.Minute)
	label := nominal.Format("2006-01-02 15:04")
	candidate := time.Date(nominal.Year(), nominal.Month(), nominal.Day(), nominal.Hour(), nominal.Minute(), 0, 0, loc)
	if candidate.Format("2006-01-02 15:04") != label {
		return time.Time{}, errors.New("local time does not exist")
	}
	offsets := map[int]bool{}
	for _, hours := range []int{-48, -24, 0, 24, 48} {
		_, off := candidate.Add(time.Duration(hours) * time.Hour).Zone()
		offsets[off] = true
	}
	for off := range offsets {
		other := nominal.Add(-time.Duration(off) * time.Second)
		if !other.Equal(candidate) && other.In(loc).Format("2006-01-02 15:04") == label {
			return time.Time{}, errors.New("ambiguous local time")
		}
	}
	return candidate.UTC(), nil
}
