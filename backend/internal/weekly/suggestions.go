package weekly

import (
	"arezo/internal/access"
	"arezo/internal/timetable"
	"context"
	"database/sql"
	"sort"
	"time"
)

const SuggestionChecks = 32
const SuggestionResults = 5
const SuggestionPlanEntries = 40

type SuggestionQuery struct {
	ID    string `json:"id"`
	Value Input  `json:"value"`
	Entry Entry  `json:"entry"`
}
type TimeSuggestion struct {
	SlotIDs     []string `json:"slotIds"`
	Weekday     int      `json:"weekday"`
	ShiftID     string   `json:"shiftId"`
	StartMinute int      `json:"startMinute"`
	EndMinute   int      `json:"endMinute"`
	Minutes     int      `json:"minutes"`
}
type TimeSuggestions struct {
	Items     []TimeSuggestion `json:"items"`
	Checked   int              `json:"checked"`
	Total     int              `json:"total"`
	Limited   bool             `json:"limited"`
	Blockers  []Issue          `json:"blockers"`
	CheckedAt string           `json:"checkedAt"`
}

// Enumerate only same-duration, consecutive teaching windows. Resolve is the
// existing authority for gaps, breaks, shifts and teaching minutes.
func matchingWindows(pattern timetable.Record, minutes int) []TimeSuggestion {
	slots := append([]timetable.Slot{}, pattern.Slots...)
	shift := map[string]int{}
	for i, s := range pattern.Shifts {
		shift[s.ID] = i
	}
	sort.Slice(slots, func(i, j int) bool {
		a, b := slots[i], slots[j]
		if a.Weekday != b.Weekday {
			return (a.Weekday+1)%7 < (b.Weekday+1)%7
		}
		if shift[a.ShiftID] != shift[b.ShiftID] {
			return shift[a.ShiftID] < shift[b.ShiftID]
		}
		if a.StartMinute != b.StartMinute {
			return a.StartMinute < b.StartMinute
		}
		return a.ID < b.ID
	})
	out := []TimeSuggestion{}
	if minutes <= 0 {
		return out
	}
	for i, first := range slots {
		if first.Kind != "teaching" {
			continue
		}
		ids := []string{}
		sum := 0
		for _, slot := range slots[i:] {
			if slot.Weekday != first.Weekday || slot.ShiftID != first.ShiftID {
				break
			}
			if slot.Kind != "teaching" {
				continue
			}
			ids = append(ids, slot.ID)
			sum += slot.EndMinute - slot.StartMinute
			if sum > minutes || len(ids) > 32 {
				break
			}
			if sum == minutes {
				if w, e := Resolve(pattern, ids); e == nil {
					out = append(out, TimeSuggestion{SlotIDs: append([]string{}, ids...), Weekday: w.Day, ShiftID: w.ShiftID, StartMinute: w.Start, EndMinute: w.End, Minutes: w.Minutes})
				}
				break
			}
		}
	}
	return out
}
func (s Service) Suggest(ctx context.Context, h []byte, c string, q SuggestionQuery) (TimeSuggestions, error) {
	if q.ID != "" && !uuid.MatchString(q.ID) {
		return TimeSuggestions{}, Invalid
	}
	if e := validate(&q.Value); e != nil {
		return TimeSuggestions{}, e
	}
	// Validate the proposed replacement using the normal plan contract too.
	next := q.Value
	next.Entries = []Entry{}
	for _, e := range q.Value.Entries {
		if e.ID != q.Entry.ID {
			next.Entries = append(next.Entries, e)
		}
	}
	next.Entries = append(next.Entries, q.Entry)
	if e := validate(&next); e != nil {
		return TimeSuggestions{}, e
	}
	if len(next.Entries) > SuggestionPlanEntries {
		return TimeSuggestions{}, RuleError{"پیشنهاد زمان در این مرحله برای طرح‌های تا ۴۰ جلسه است؛ ویرایش دستی طرح همچنان در دسترس است."}
	}
	return s.Repository.Suggest(ctx, h, c, q)
}
func (s Postgres) Suggest(ctx context.Context, h []byte, c string, q SuggestionQuery) (TimeSuggestions, error) {
	out := TimeSuggestions{Items: []TimeSuggestion{}, Blockers: []Issue{}, CheckedAt: time.Now().UTC().Format(time.RFC3339)}
	ctx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	tx, e := s.DB.BeginTx(ctx, &sql.TxOptions{Isolation: sql.LevelRepeatableRead})
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	if _, e = tx.ExecContext(ctx, "SET LOCAL statement_timeout='10s'"); e != nil {
		return out, e
	}
	if _, e = access.Require(ctx, tx, h, c, "calendar.weekly.manage"); e != nil {
		return out, e
	}
	record, e := candidate(ctx, tx, c, q.ID, q.Value)
	if e != nil {
		return out, e
	}
	duration, e := Resolve(record.Pattern, q.Entry.SlotIDs)
	if e != nil {
		return out, e
	}
	// All other entries are pinned. An edited entry is removed only in this local
	// projection; no plan, reservation or publication is changed by this method.
	base := []Entry{}
	for _, entry := range record.Entries {
		if entry.ID != q.Entry.ID {
			base = append(base, entry)
		}
	}
	record.Entries = base
	baseline, e := inspect(ctx, tx, c, record)
	if e != nil {
		return out, e
	}
	if !baseline.Report.Feasible {
		out.Blockers = baseline.Report.Blockers
		return out, nil
	}
	windows := matchingWindows(record.Pattern, duration.Minutes)
	out.Total = len(windows)
	seen := map[string]bool{}
	for _, window := range windows {
		if out.Checked >= SuggestionChecks || len(out.Items) >= SuggestionResults {
			break
		}
		if e = ctx.Err(); e != nil {
			return out, e
		}
		proposed := q.Entry
		proposed.SlotIDs = window.SlotIDs
		trial := record
		trial.Entries = append(append([]Entry{}, base...), proposed)
		detail, e := inspect(ctx, tx, c, trial)
		if e != nil {
			return out, e
		}
		out.Checked++
		if detail.Report.Feasible {
			out.Items = append(out.Items, window)
		} else {
			for _, issue := range detail.Report.Blockers {
				if !seen[issue.Code] && len(out.Blockers) < 8 {
					seen[issue.Code] = true
					out.Blockers = append(out.Blockers, issue)
				}
			}
		}
	}
	out.Limited = out.Checked < out.Total
	return out, nil
}
