package weekly

import (
	"arezo/internal/access"
	"context"
	"database/sql"
	"sort"
	"strings"
	"time"
)

const ReplanChecks = 64
const ReplanMovable = 6
const ReplanWindows = 8
const ReplanResults = 3

type PreferenceWeights struct {
	TeacherPreferences int `json:"teacherPreferences"`
	KeepTimes          int `json:"keepTimes"`
	CompactDays        int `json:"compactDays"`
	SpreadDays         int `json:"spreadDays"`
}
type ReplanQuery struct {
	ID      string            `json:"id"`
	Value   Input             `json:"value"`
	MoveIDs []string          `json:"moveIds"`
	Weights PreferenceWeights `json:"weights"`
}
type PlanMetrics struct {
	PreferenceMinutes int `json:"preferenceMinutes"`
	Moved             int `json:"moved"`
	MovedMinutes      int `json:"movedMinutes"`
	GapMinutes        int `json:"gapMinutes"`
	ImbalanceMinutes  int `json:"imbalanceMinutes"`
}
type PlanProposal struct {
	Entries []Entry     `json:"entries"`
	Metrics PlanMetrics `json:"metrics"`
	Cost    int64       `json:"cost"`
	key     string
}
type Replans struct {
	PreferenceInstructors int            `json:"preferenceInstructors"`
	Items                 []PlanProposal `json:"items"`
	Checked               int            `json:"checked"`
	Evaluated             int            `json:"evaluated"`
	Limited               bool           `json:"limited"`
	Movable               int            `json:"movable"`
	Pinned                int            `json:"pinned"`
	Blockers              []Issue        `json:"blockers"`
	CheckedAt             string         `json:"checkedAt"`
}

func slotSetKey(ids []string) string {
	copy := append([]string{}, ids...)
	sort.Strings(copy)
	return strings.Join(copy, ",")
}
func proposalKey(entries []Entry) string {
	values := []string{}
	for _, e := range entries {
		values = append(values, e.ID+":"+slotSetKey(e.SlotIDs))
	}
	sort.Strings(values)
	return strings.Join(values, ";")
}
func measurePlan(original Record, entries []Entry) (PlanMetrics, error) {
	out := PlanMetrics{PreferenceMinutes: preferenceMinutes(original, entries)}
	old := map[string]Entry{}
	for _, e := range original.Entries {
		old[e.ID] = e
	}
	type lesson struct {
		class  string
		window Window
	}
	lessons := []lesson{}
	loads := map[string]map[int]int{}
	days := map[int]bool{}
	for _, slot := range original.Pattern.Slots {
		if slot.Kind == "teaching" {
			days[slot.Weekday] = true
		}
	}
	for _, e := range entries {
		w, err := Resolve(original.Pattern, e.SlotIDs)
		if err != nil {
			return out, err
		}
		if before, ok := old[e.ID]; ok && slotSetKey(before.SlotIDs) != slotSetKey(e.SlotIDs) {
			out.Moved++
			out.MovedMinutes += w.Minutes
		}
		lessons = append(lessons, lesson{e.ClassID, w})
		if loads[e.ClassID] == nil {
			loads[e.ClassID] = map[int]int{}
		}
		loads[e.ClassID][w.Day] += w.Minutes
	}
	for _, byDay := range loads {
		lo, hi := 10081, 0
		for day := range days {
			n := byDay[day]
			lo = min(lo, n)
			hi = max(hi, n)
		}
		if len(days) > 0 {
			out.ImbalanceMinutes += hi - lo
		}
	}
	// Count unassigned teaching bells between the first and last class lesson in
	// each shift/day. Configured breaks and unconfigured clock gaps are not costs.
	for class := range loads {
		for _, slot := range original.Pattern.Slots {
			if slot.Kind != "teaching" {
				continue
			}
			first, last := 1441, -1
			occupied := false
			for _, l := range lessons {
				if l.class != class || l.window.Day != slot.Weekday || l.window.ShiftID != slot.ShiftID {
					continue
				}
				first = min(first, l.window.Start)
				last = max(last, l.window.End)
				if l.window.Start <= slot.StartMinute && l.window.End >= slot.EndMinute {
					occupied = true
				}
			}
			if !occupied && slot.StartMinute >= first && slot.EndMinute <= last {
				out.GapMinutes += slot.EndMinute - slot.StartMinute
			}
		}
	}
	return out, nil
}
func weightedCost(m PlanMetrics, w PreferenceWeights) int64 {
	return int64(m.PreferenceMinutes)*int64(w.TeacherPreferences) + int64(m.MovedMinutes)*int64(w.KeepTimes) + int64(m.GapMinutes)*int64(w.CompactDays) + int64(m.ImbalanceMinutes)*int64(w.SpreadDays)
}

// Bounded DFS over existing entries only. Every non-selected entry stays pinned.
// Complete visited assignments are ranked; absence is never an impossibility proof.
func searchReplans(ctx context.Context, record Record, ids []string, weights PreferenceWeights, accept func(Record) ([]Issue, error)) (Replans, error) {
	return searchReplansBudget(ctx, record, ids, weights, accept, ReplanChecks, ReplanResults)
}
func searchReplansBudget(ctx context.Context, record Record, ids []string, weights PreferenceWeights, accept func(Record) ([]Issue, error), budget, resultLimit int) (Replans, error) {
	out := Replans{PreferenceInstructors: len(record.preferences), Items: []PlanProposal{}, Blockers: []Issue{}, Movable: len(ids), Pinned: len(record.Entries) - len(ids), CheckedAt: time.Now().UTC().Format(time.RFC3339)}
	selected := map[string]bool{}
	for _, id := range ids {
		selected[id] = true
	}
	type variable struct {
		entry   Entry
		windows []TimeSuggestion
	}
	vars := []variable{}
	base := record
	base.Entries = []Entry{}
	for _, entry := range record.Entries {
		if !selected[entry.ID] {
			base.Entries = append(base.Entries, entry)
			continue
		}
		w, err := Resolve(record.Pattern, entry.SlotIDs)
		if err != nil {
			return out, err
		}
		all := matchingWindows(record.Pattern, w.Minutes)
		// Prefer the incumbent assignment first so a feasible current plan is seen
		// before alternatives. Sorting the finished proposals still follows weights.
		sort.SliceStable(all, func(i, j int) bool {
			return slotSetKey(all[i].SlotIDs) == slotSetKey(entry.SlotIDs) && slotSetKey(all[j].SlotIDs) != slotSetKey(entry.SlotIDs)
		})
		if len(all) > ReplanWindows {
			out.Limited = true
			all = all[:ReplanWindows]
		}
		vars = append(vars, variable{entry, all})
	}
	sort.Slice(vars, func(i, j int) bool {
		if len(vars[i].windows) != len(vars[j].windows) {
			return len(vars[i].windows) < len(vars[j].windows)
		}
		return vars[i].entry.ID < vars[j].entry.ID
	})
	issues, err := accept(base)
	if err != nil {
		return out, err
	}
	if len(issues) > 0 {
		out.Blockers = issues
		return out, nil
	}
	seenIssue := map[string]bool{}
	solutions := map[string]bool{}
	all := []PlanProposal{}
	var visit func([]Entry, int) error
	visit = func(assigned []Entry, depth int) error {
		if err := ctx.Err(); err != nil {
			return err
		}
		if depth == len(vars) {
			key := proposalKey(assigned)
			if solutions[key] {
				return nil
			}
			solutions[key] = true
			full := append(append([]Entry{}, base.Entries...), assigned...)
			metrics, err := measurePlan(record, full)
			if err != nil {
				return err
			}
			all = append(all, PlanProposal{Entries: append([]Entry{}, assigned...), Metrics: metrics, Cost: weightedCost(metrics, weights), key: key})
			out.Evaluated++
			return nil
		}
		for _, window := range vars[depth].windows {
			if out.Checked >= budget {
				out.Limited = true
				return nil
			}
			entry := vars[depth].entry
			entry.SlotIDs = window.SlotIDs
			next := append(append([]Entry{}, assigned...), entry)
			trial := base
			trial.Entries = append(append([]Entry{}, base.Entries...), next...)
			issues, err := accept(trial)
			if err != nil {
				return err
			}
			out.Checked++
			if len(issues) > 0 {
				for _, issue := range issues {
					if !seenIssue[issue.Code] && len(out.Blockers) < 8 {
						seenIssue[issue.Code] = true
						out.Blockers = append(out.Blockers, issue)
					}
				}
				continue
			}
			if err = visit(next, depth+1); err != nil {
				return err
			}
		}
		return nil
	}
	if err = visit(nil, 0); err != nil {
		return out, err
	}
	sort.Slice(all, func(i, j int) bool {
		if all[i].Cost != all[j].Cost {
			return all[i].Cost < all[j].Cost
		}
		return all[i].key < all[j].key
	})
	out.Items = all[:min(len(all), resultLimit)]
	return out, nil
}
func (s Service) Replan(ctx context.Context, h []byte, c string, q ReplanQuery) (Replans, error) {
	if q.ID != "" && !uuid.MatchString(q.ID) {
		return Replans{}, Invalid
	}
	if err := validate(&q.Value); err != nil {
		return Replans{}, err
	}
	if len(q.Value.Entries) > SuggestionPlanEntries {
		return Replans{}, RuleError{"پیشنهاد چندجلسه‌ای در این مرحله برای طرح‌های تا ۴۰ جلسه است؛ ویرایش دستی همچنان در دسترس است."}
	}
	if len(q.MoveIDs) < 1 || !validIDs(q.MoveIDs, ReplanMovable) {
		return Replans{}, Invalid
	}
	found := map[string]bool{}
	for _, e := range q.Value.Entries {
		found[e.ID] = true
	}
	for _, id := range q.MoveIDs {
		if !found[id] {
			return Replans{}, Invalid
		}
	}
	w := q.Weights
	if w.KeepTimes < 0 || w.KeepTimes > 10 || w.CompactDays < 0 || w.CompactDays > 10 || w.SpreadDays < 0 || w.SpreadDays > 10 || w.TeacherPreferences < 0 || w.TeacherPreferences > 10 || w.KeepTimes+w.CompactDays+w.SpreadDays+w.TeacherPreferences == 0 {
		return Replans{}, Invalid
	}
	return s.Repository.Replan(ctx, h, c, q)
}
func (s Postgres) Replan(ctx context.Context, h []byte, c string, q ReplanQuery) (Replans, error) {
	ctx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	tx, err := s.DB.BeginTx(ctx, &sql.TxOptions{Isolation: sql.LevelRepeatableRead})
	if err != nil {
		return Replans{}, err
	}
	defer tx.Rollback()
	if _, err = tx.ExecContext(ctx, "SET LOCAL statement_timeout='10s'"); err != nil {
		return Replans{}, err
	}
	if _, err = access.Require(ctx, tx, h, c, "calendar.weekly.manage"); err != nil {
		return Replans{}, err
	}
	record, err := candidate(ctx, tx, c, q.ID, q.Value)
	if err != nil {
		return Replans{}, err
	}
	if err = loadInstructorPreferences(ctx, tx, c, &record); err != nil {
		return Replans{}, err
	}
	return searchReplans(ctx, record, q.MoveIDs, q.Weights, func(trial Record) ([]Issue, error) {
		detail, err := inspect(ctx, tx, c, trial)
		return detail.Report.Blockers, err
	})
}
