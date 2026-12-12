package weekly

import (
	"arezo/internal/access"
	"context"
	"crypto/rand"
	"database/sql"
	"fmt"
	"github.com/lib/pq"
	"sort"
	"strings"
	"time"
)

const GoalTemplates = 3
const GoalNewEntries = 6
const GoalDurationPlans = 8
const GoalPartitionNodes = 4096

type GoalWeights struct {
	TeacherPreferences int `json:"teacherPreferences"`
	CompactDays        int `json:"compactDays"`
	SpreadDays         int `json:"spreadDays"`
}
type GoalQuery struct {
	ID              string      `json:"id"`
	Value           Input       `json:"value"`
	PatternRevision int         `json:"patternRevision"`
	TemplateIDs     []string    `json:"templateIds"`
	Weights         GoalWeights `json:"weights"`
}
type GoalCoverage struct {
	OfferingID       string `json:"offeringId"`
	Title            string `json:"title"`
	GoalMinutes      int    `json:"goalMinutes"`
	AssignedMinutes  int    `json:"assignedMinutes"`
	RemainingMinutes int    `json:"remainingMinutes"`
	Status           string `json:"status"`
}
type GoalProposal struct {
	PreferenceMinutes int     `json:"preferenceMinutes"`
	Entries           []Entry `json:"entries"`
	AddedMinutes      int     `json:"addedMinutes"`
	GapMinutes        int     `json:"gapMinutes"`
	ImbalanceMinutes  int     `json:"imbalanceMinutes"`
	Cost              int64   `json:"cost"`
	key               string
}
type GoalSuggestions struct {
	PreferenceInstructors int            `json:"preferenceInstructors"`
	Status                string         `json:"status"`
	Coverage              []GoalCoverage `json:"coverage"`
	Items                 []GoalProposal `json:"items"`
	Checked               int            `json:"checked"`
	Evaluated             int            `json:"evaluated"`
	DurationPlans         int            `json:"durationPlans"`
	Limited               bool           `json:"limited"`
	Blockers              []Issue        `json:"blockers"`
	CheckedAt             string         `json:"checkedAt"`
}

// Enumerate non-permuted exact partitions, explicitly bounded even when a large
// residue has no solution. A cutoff never becomes an impossibility claim.
func durationPartitions(ctx context.Context, remaining int, allowed []int, maxCount int) ([][]int, bool, error) {
	values := append([]int{}, allowed...)
	sort.Sort(sort.Reverse(sort.IntSlice(values)))
	unique := []int{}
	for _, n := range values {
		if n > 0 && (len(unique) == 0 || unique[len(unique)-1] != n) {
			unique = append(unique, n)
		}
	}
	out := [][]int{}
	nodes := 0
	limited := false
	var visit func(int, int, []int) error
	visit = func(left, start int, chosen []int) error {
		if err := ctx.Err(); err != nil {
			return err
		}
		if nodes >= GoalPartitionNodes || len(out) > GoalDurationPlans {
			limited = true
			return nil
		}
		nodes++
		if left == 0 {
			out = append(out, append([]int{}, chosen...))
			return nil
		}
		if len(chosen) >= maxCount || start >= len(unique) || left > unique[start]*(maxCount-len(chosen)) {
			return nil
		}
		for i := start; i < len(unique); i++ {
			if unique[i] <= left {
				if err := visit(left-unique[i], i, append(append([]int{}, chosen...), unique[i])); err != nil {
					return err
				}
			}
			if limited {
				return nil
			}
		}
		return nil
	}
	if remaining > 0 && maxCount > 0 {
		if err := visit(remaining, 0, nil); err != nil {
			return out, limited, err
		}
	}
	if len(out) > GoalDurationPlans {
		out = out[:GoalDurationPlans]
		limited = true
	}
	sort.SliceStable(out, func(i, j int) bool { return len(out[i]) < len(out[j]) })
	return out, limited, nil
}
func newGoalID() (string, error) {
	var b [16]byte
	if _, err := rand.Read(b[:]); err != nil {
		return "", err
	}
	b[6] = (b[6] & 15) | 64
	b[8] = (b[8] & 63) | 128
	return fmt.Sprintf("%x-%x-%x-%x-%x", b[:4], b[4:6], b[6:8], b[8:10], b[10:]), nil
}
func goalSignature(entries []Entry) string {
	parts := []string{}
	for _, e := range entries {
		parts = append(parts, e.OfferingID+":"+e.LessonKind+":"+slotSetKey(e.SlotIDs))
	}
	sort.Strings(parts)
	return strings.Join(parts, ";")
}

type goalDemand struct {
	template Entry
	parts    [][]int
	ids      []string
}

func generateGoals(ctx context.Context, record Record, templates []Entry, allowed map[string][]int, titles map[string]string, weights GoalWeights, newID func() (string, error), accept func(Record) ([]Issue, error)) (GoalSuggestions, error) {
	out := GoalSuggestions{PreferenceInstructors: len(record.preferences), Status: "no_complete_proposal", Coverage: []GoalCoverage{}, Items: []GoalProposal{}, Blockers: []Issue{}, CheckedAt: time.Now().UTC().Format(time.RFC3339)}
	goals := map[string]int{}
	for _, g := range record.Goals {
		goals[g.OfferingID] = g.Minutes
	}
	assigned := map[string]int{}
	usedIDs := map[string]bool{}
	for _, entry := range record.Entries {
		w, err := Resolve(record.Pattern, entry.SlotIDs)
		if err != nil {
			return out, err
		}
		assigned[entry.OfferingID] += w.Minutes
		usedIDs[entry.ID] = true
	}
	templates = append([]Entry{}, templates...)
	sort.Slice(templates, func(i, j int) bool { return templates[i].OfferingID < templates[j].OfferingID })
	maxNew := min(GoalNewEntries, SuggestionPlanEntries-len(record.Entries))
	demands := []goalDemand{}
	needsInput, unmatched := false, false
	for _, entry := range templates {
		coverage := GoalCoverage{OfferingID: entry.OfferingID, Title: titles[entry.OfferingID], GoalMinutes: goals[entry.OfferingID], AssignedMinutes: assigned[entry.OfferingID], Status: "covered"}
		coverage.RemainingMinutes = max(0, coverage.GoalMinutes-coverage.AssignedMinutes)
		if coverage.GoalMinutes == 0 {
			coverage.Status = "goal_missing"
			needsInput = true
		} else if coverage.AssignedMinutes > coverage.GoalMinutes {
			coverage.Status = "over_goal"
		} else if coverage.RemainingMinutes > 0 {
			parts, limited, err := durationPartitions(ctx, coverage.RemainingMinutes, allowed[entry.OfferingID], maxNew)
			if err != nil {
				return out, err
			}
			out.Limited = out.Limited || limited
			coverage.Status = "pending"
			if len(parts) == 0 {
				coverage.Status = "duration_unmatched"
				unmatched = true
				out.Blockers = append(out.Blockers, Issue{Code: "goal.duration", Message: "برای «" + coverage.Title + "» در محدودهٔ این جست‌وجو، تقسیم دقیق ساعت باقی‌مانده با مدت‌های مجاز پیدا نشد."})
			}
			demands = append(demands, goalDemand{template: entry, parts: parts})
		}
		out.Coverage = append(out.Coverage, coverage)
	}
	if needsInput {
		out.Status = "needs_input"
		return out, nil
	}
	if len(demands) == 0 {
		out.Status = "no_additions"
		return out, nil
	}
	if unmatched {
		return out, nil
	}
	issues, err := accept(record)
	if err != nil {
		return out, err
	}
	if len(issues) > 0 {
		out.Status = "blocked"
		out.Blockers = issues
		return out, nil
	}
	// Generate a private pool once per offering. Different alternatives share the
	// same fresh identities until one is explicitly added to the browser draft.
	for i := range demands {
		for n := 0; n < maxNew; n++ {
			id, err := newID()
			if err != nil {
				return out, err
			}
			if !uuid.MatchString(id) || usedIDs[id] {
				return out, Invalid
			}
			usedIDs[id] = true
			demands[i].ids = append(demands[i].ids, id)
		}
	}
	plans := [][][]int{}
	var combine func(int, int, [][]int)
	combine = func(i, count int, selected [][]int) {
		if len(plans) > GoalDurationPlans {
			return
		}
		if i == len(demands) {
			plans = append(plans, append([][]int{}, selected...))
			return
		}
		for _, part := range demands[i].parts {
			if count+len(part) <= maxNew {
				combine(i+1, count+len(part), append(append([][]int{}, selected...), part))
			}
		}
	}
	combine(0, 0, nil)
	if len(plans) > GoalDurationPlans {
		out.Limited = true
		plans = plans[:GoalDurationPlans]
	}
	if len(plans) == 0 {
		out.Blockers = append(out.Blockers, Issue{Code: "goal.count", Message: "هدف‌های انتخاب‌شده در سقف شش جلسهٔ تازه یا ظرفیت این جست‌وجو با هم تکمیل نشدند."})
		return out, nil
	}
	seen := map[string]bool{}
	seenIssue := map[string]bool{}
	all := []GoalProposal{}
	for _, parts := range plans {
		if out.Checked >= ReplanChecks {
			out.Limited = true
			break
		}
		trial := record
		trial.Entries = append([]Entry{}, record.Entries...)
		ids := []string{}
		matches := true
		for i, part := range parts {
			for n, minutes := range part {
				windows := matchingWindows(record.Pattern, minutes)
				if len(windows) == 0 {
					matches = false
					key := fmt.Sprintf("window:%s:%d", demands[i].template.OfferingID, minutes)
					if !seenIssue[key] && len(out.Blockers) < 8 {
						seenIssue[key] = true
						out.Blockers = append(out.Blockers, Issue{Code: "goal.window", Message: fmt.Sprintf("برای «%s» بازهٔ پیوستهٔ %d دقیقه تدریس در ساعت‌بندی پیدا نشد.", titles[demands[i].template.OfferingID], minutes)})
					}
					break
				}
				entry := demands[i].template
				entry.ID = demands[i].ids[n]
				entry.SlotIDs = windows[0].SlotIDs
				entry.Note = ""
				ids = append(ids, entry.ID)
				trial.Entries = append(trial.Entries, entry)
			}
			if !matches {
				break
			}
		}
		out.DurationPlans++
		if !matches {
			continue
		}
		result, err := searchReplansBudget(ctx, trial, ids, PreferenceWeights{TeacherPreferences: weights.TeacherPreferences, CompactDays: weights.CompactDays, SpreadDays: weights.SpreadDays}, func(candidate Record) ([]Issue, error) {
			if len(candidate.Entries) == len(record.Entries) {
				return nil, nil
			}
			return accept(candidate)
		}, ReplanChecks-out.Checked, ReplanChecks)
		if err != nil {
			return out, err
		}
		out.Checked += result.Checked
		out.Limited = out.Limited || result.Limited
		for _, issue := range result.Blockers {
			if !seenIssue[issue.Code] && len(out.Blockers) < 8 {
				seenIssue[issue.Code] = true
				out.Blockers = append(out.Blockers, issue)
			}
		}
		for _, proposal := range result.Items {
			key := goalSignature(proposal.Entries)
			if seen[key] {
				continue
			}
			seen[key] = true
			added := 0
			for _, entry := range proposal.Entries {
				w, err := Resolve(record.Pattern, entry.SlotIDs)
				if err != nil {
					return out, err
				}
				added += w.Minutes
			}
			all = append(all, GoalProposal{PreferenceMinutes: proposal.Metrics.PreferenceMinutes, Entries: proposal.Entries, AddedMinutes: added, GapMinutes: proposal.Metrics.GapMinutes, ImbalanceMinutes: proposal.Metrics.ImbalanceMinutes, Cost: proposal.Cost, key: key})
		}
	}
	out.Evaluated = len(all)
	sort.Slice(all, func(i, j int) bool {
		if all[i].Cost != all[j].Cost {
			return all[i].Cost < all[j].Cost
		}
		if len(all[i].Entries) != len(all[j].Entries) {
			return len(all[i].Entries) < len(all[j].Entries)
		}
		return all[i].key < all[j].key
	})
	out.Items = all[:min(len(all), ReplanResults)]
	if len(out.Items) > 0 {
		out.Status = "available"
	}
	return out, nil
}
func (s Service) GoalSuggestions(ctx context.Context, h []byte, c string, q GoalQuery) (GoalSuggestions, error) {
	if q.PatternRevision < 1 || (q.ID != "" && !uuid.MatchString(q.ID)) {
		return GoalSuggestions{}, Invalid
	}
	if err := validate(&q.Value); err != nil {
		return GoalSuggestions{}, err
	}
	if len(q.Value.Entries) > SuggestionPlanEntries {
		return GoalSuggestions{}, RuleError{"تکمیل هدف در این مرحله برای طرح‌های تا ۴۰ جلسه است؛ ویرایش دستی در دسترس است."}
	}
	if len(q.TemplateIDs) < 1 || !validIDs(q.TemplateIDs, GoalTemplates) {
		return GoalSuggestions{}, Invalid
	}
	byID := map[string]Entry{}
	for _, entry := range q.Value.Entries {
		byID[entry.ID] = entry
	}
	offerings := map[string]bool{}
	for _, id := range q.TemplateIDs {
		entry, ok := byID[id]
		if !ok || offerings[entry.OfferingID] {
			return GoalSuggestions{}, Invalid
		}
		offerings[entry.OfferingID] = true
	}
	w := q.Weights
	if w.CompactDays < 0 || w.CompactDays > 10 || w.SpreadDays < 0 || w.SpreadDays > 10 || w.TeacherPreferences < 0 || w.TeacherPreferences > 10 || w.CompactDays+w.SpreadDays+w.TeacherPreferences == 0 {
		return GoalSuggestions{}, Invalid
	}
	return s.Repository.GoalSuggestions(ctx, h, c, q)
}
func (s Postgres) GoalSuggestions(ctx context.Context, h []byte, c string, q GoalQuery) (GoalSuggestions, error) {
	ctx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	tx, err := s.DB.BeginTx(ctx, &sql.TxOptions{Isolation: sql.LevelRepeatableRead})
	if err != nil {
		return GoalSuggestions{}, err
	}
	defer tx.Rollback()
	if _, err = tx.ExecContext(ctx, "SET LOCAL statement_timeout='10s'"); err != nil {
		return GoalSuggestions{}, err
	}
	if _, err = access.Require(ctx, tx, h, c, "calendar.weekly.manage"); err != nil {
		return GoalSuggestions{}, err
	}
	record, err := candidate(ctx, tx, c, q.ID, q.Value)
	if err != nil {
		return GoalSuggestions{}, err
	}
	if record.Pattern.Revision != q.PatternRevision {
		return GoalSuggestions{}, Conflict
	}
	wanted := map[string]bool{}
	for _, id := range q.TemplateIDs {
		wanted[id] = true
	}
	templates := []Entry{}
	offerings := []string{}
	for _, entry := range record.Entries {
		if wanted[entry.ID] {
			templates = append(templates, entry)
			offerings = append(offerings, entry.OfferingID)
		}
	}
	rows, err := tx.QueryContext(ctx, "SELECT id,title,session_minutes FROM education_offerings WHERE center=$1 AND year_id::text=$2 AND id::text=ANY($3::text[]) AND deleted_at IS NULL", c, record.YearID, pq.Array(offerings))
	if err != nil {
		return GoalSuggestions{}, err
	}
	allowed := map[string][]int{}
	titles := map[string]string{}
	for rows.Next() {
		var id, title string
		var minutes pq.Int64Array
		if err = rows.Scan(&id, &title, &minutes); err != nil {
			rows.Close()
			return GoalSuggestions{}, err
		}
		if len(minutes) > 32 {
			rows.Close()
			return GoalSuggestions{}, Invalid
		}
		for _, m := range minutes {
			if m < 1 || m > 1440 {
				rows.Close()
				return GoalSuggestions{}, Invalid
			}
			allowed[id] = append(allowed[id], int(m))
		}
		titles[id] = title
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return GoalSuggestions{}, err
	}
	if len(titles) != len(templates) {
		return GoalSuggestions{}, Invalid
	}
	if err = loadInstructorPreferences(ctx, tx, c, &record); err != nil {
		return GoalSuggestions{}, err
	}
	return generateGoals(ctx, record, templates, allowed, titles, q.Weights, newGoalID, func(trial Record) ([]Issue, error) {
		detail, err := inspect(ctx, tx, c, trial)
		return detail.Report.Blockers, err
	})
}
