package weekly

import (
	"arezo/internal/education"
	"context"
	"database/sql"
	"encoding/json"
	"github.com/lib/pq"
	"sort"
)

// Only this request's annual preference snapshot is used; it is never persisted in a plan.
type instructorPreferences map[string][]education.WeeklyRange

func loadInstructorPreferences(ctx context.Context, tx *sql.Tx, c string, r *Record) error {
	ids := []string{}
	seen := map[string]bool{}
	for _, e := range r.Entries {
		for _, id := range e.InstructorIDs {
			if !seen[id] {
				ids = append(ids, id)
				seen[id] = true
			}
		}
	}
	r.preferences = instructorPreferences{}
	rows, err := tx.QueryContext(ctx, `SELECT p.instructor_id,p.ranges FROM education_instructor_preferences p JOIN education_instructors i ON i.center=p.center AND i.id=p.instructor_id WHERE p.center=$1 AND i.year_id=$2 AND i.deleted_at IS NULL AND p.instructor_id::text=ANY($3::text[])`, c, r.YearID, pq.Array(ids))
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var id string
		var raw []byte
		var ranges []education.WeeklyRange
		if err = rows.Scan(&id, &raw); err != nil {
			return err
		}
		if err = json.Unmarshal(raw, &ranges); err != nil {
			return err
		}
		if len(ranges) > 0 {
			r.preferences[id] = ranges
		}
	}
	return rows.Err()
}

// A co-taught minute counts once per teacher. Breaks are excluded, and an
// unconfigured teacher is neutral. Union intervals defensively before measuring.
func preferenceMinutes(record Record, entries []Entry) int {
	total := 0
	for _, e := range entries {
		for _, id := range e.InstructorIDs {
			ranges := record.preferences[id]
			if len(ranges) == 0 {
				continue
			}
			for _, slot := range record.Pattern.Slots {
				selected := false
				for _, sid := range e.SlotIDs {
					if slot.ID == sid {
						selected = true
						break
					}
				}
				if !selected || slot.Kind != "teaching" {
					continue
				}
				intervals := []education.TimeRange{}
				for _, r := range ranges {
					if r.Day == (slot.Weekday+1)%7 {
						a, b := max(slot.StartMinute, r.Start), min(slot.EndMinute, r.End)
						if b > a {
							intervals = append(intervals, education.TimeRange{Start: a, End: b})
						}
					}
				}
				sort.Slice(intervals, func(i, j int) bool { return intervals[i].Start < intervals[j].Start })
				covered, end := 0, -1
				for _, r := range intervals {
					if r.End > end {
						covered += r.End - max(r.Start, end)
						end = r.End
					}
				}
				total += slot.EndMinute - slot.StartMinute - covered
			}
		}
	}
	return total
}
