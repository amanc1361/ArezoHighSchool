package scheduling

import "sort"

// Covers joins touching availability intervals before checking a lesson window.
func Covers(ranges []Interval, window Interval) bool {
	if window.Start >= window.End {
		return false
	}
	items := append([]Interval{}, ranges...)
	sort.Slice(items, func(i, j int) bool { return items[i].Start < items[j].Start })
	cursor := window.Start
	for _, r := range items {
		if r.End <= cursor {
			continue
		}
		if r.Start > cursor {
			return false
		}
		cursor = r.End
		if cursor >= window.End {
			return true
		}
	}
	return false
}
