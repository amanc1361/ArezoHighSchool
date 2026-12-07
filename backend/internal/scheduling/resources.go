// Package scheduling owns scheduling feasibility rules independently of storage and HTTP.
package scheduling

import "sort"

type Equipment struct {
	ID    string
	Count int
}
type Space struct {
	ID        string
	KindID    string
	Capacity  int
	Active    bool
	Equipment []Equipment
}
type Requirements struct {
	Participants int
	KindID       string
	Equipment    []Equipment
}
type Blocker struct {
	Code       string
	ResourceID string
	Required   int
	Available  int
}

// CheckSpace returns all resource shortages, allowing the planner to explain
// why a classroom or workshop is unsuitable instead of silently omitting it.
func CheckSpace(space Space, need Requirements) []Blocker {
	blockers := []Blocker{}
	if !space.Active {
		blockers = append(blockers, Blocker{Code: "space.inactive", ResourceID: space.ID})
	}
	if need.Participants < 1 || space.Capacity < 0 {
		blockers = append(blockers, Blocker{Code: "capacity.invalid", ResourceID: space.ID})
	} else if space.Capacity < need.Participants {
		blockers = append(blockers, Blocker{Code: "capacity.insufficient", ResourceID: space.ID, Required: need.Participants, Available: space.Capacity})
	}
	if need.KindID != "" && need.KindID != space.KindID {
		blockers = append(blockers, Blocker{Code: "space.kind", ResourceID: space.ID})
	}
	stock := map[string]int{}
	for _, e := range space.Equipment {
		if e.Count > 0 {
			stock[e.ID] += e.Count
		}
	}
	required := map[string]int{}
	for _, e := range need.Equipment {
		if e.ID == "" || e.Count < 1 {
			blockers = append(blockers, Blocker{Code: "equipment.invalid", ResourceID: e.ID})
			continue
		}
		required[e.ID] += e.Count
	}
	keys := make([]string, 0, len(required))
	for id := range required {
		keys = append(keys, id)
	}
	sort.Strings(keys)
	for _, id := range keys {
		if stock[id] < required[id] {
			blockers = append(blockers, Blocker{Code: "equipment.insufficient", ResourceID: id, Required: required[id], Available: stock[id]})
		}
	}
	return blockers
}

type Interval struct{ Start, End int }

// Overlaps uses half-open intervals: back-to-back lessons do not conflict.
func Overlaps(a, b Interval) bool {
	return a.Start < a.End && b.Start < b.End && a.Start < b.End && b.Start < a.End
}
