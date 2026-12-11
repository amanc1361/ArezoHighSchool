package exams

import (
	"arezo/internal/exams/assembly"
	"context"
	"database/sql"
	"strings"
	"time"
)

type Section struct {
	ID           string   `json:"id"`
	Title        string   `json:"title"`
	Instructions string   `json:"instructions"`
	Questions    []string `json:"questions"`
}
type Exception struct {
	Username    string `json:"username"`
	Minutes     int    `json:"minutes"`
	Attempts    int    `json:"attempts"`
	OpensLocal  string `json:"opensLocal"`
	ClosesLocal string `json:"closesLocal"`
}
type Rules struct {
	ResultSelection  string      `json:"resultSelection,omitempty"`
	Attempts         int         `json:"attempts"`
	ShuffleQuestions bool        `json:"shuffleQuestions"`
	ShuffleOptions   bool        `json:"shuffleOptions"`
	Backtracking     bool        `json:"backtracking"`
	ResultMode       string      `json:"resultMode"`
	ResultLocal      string      `json:"resultLocal"`
	Exceptions       []Exception `json:"exceptions"`
}
type SelectionPlan struct {
	Request assembly.Request `json:"request"`
}

func validBuilder(p Content) bool {
	if p.AssemblyDraft != nil {
		d := p.AssemblyDraft
		if len(d.Quotas) > 20 || len(d.Fixed) > 200 || len(d.Seed) > 128 || (d.Mode != "manual" && d.Mode != "random" && d.Mode != "mixed") {
			return false
		}
		for _, q := range d.Quotas {
			if q.Count < 0 || q.Count > 200 || len(q.Title) > 200 || len(q.ID) > 100 || len(q.Filter.Skill) > 300 {
				return false
			}
		}
	}
	if len(p.Sections) > 20 {
		return false
	}
	ids := map[string]bool{}
	used := map[string]bool{}
	selected := map[string]bool{}
	for _, q := range p.Questions {
		selected[q.ID] = true
	}
	for _, s := range p.Sections {
		if s.ID == "" || len(s.ID) > 100 || ids[s.ID] || len(s.Title) > 300 || len(s.Instructions) > 12000 {
			return false
		}
		ids[s.ID] = true
		for _, q := range s.Questions {
			if !selected[q] || used[q] {
				return false
			}
			used[q] = true
		}
	}
	if p.Marking != nil {
		m := p.Marking
		if m.Version != 1 || (m.Method != "full-credit" && m.Method != "penalty") || m.Wrong100 > 0 || m.Blank100 > 0 || m.Wrong100 < -100000 || m.Blank100 < -100000 || m.Method == "full-credit" && (m.Wrong100 != 0 || m.Blank100 != 0) {
			return false
		}
	}
	if p.Rules != nil {
		r := p.Rules
		if (r.ResultSelection != "" && r.ResultSelection != "latest" && r.ResultSelection != "best") || r.Attempts < 1 || r.Attempts > 10 || len(r.Exceptions) > 1000 || (r.ResultMode != "manual" && r.ResultMode != "scheduled" && r.ResultMode != "after_due") {
			return false
		}
		if r.ResultLocal != "" {
			if _, e := time.Parse("2006-01-02T15:04", r.ResultLocal); e != nil {
				return false
			}
		}
		seen := map[string]bool{}
		for _, x := range r.Exceptions {
			if x.Username == "" || len(x.Username) > 100 || seen[x.Username] || x.Minutes < 1 || x.Minutes > 1440 || x.Attempts < 1 || x.Attempts > 10 {
				return false
			}
			seen[x.Username] = true
			if _, e := time.Parse("2006-01-02T15:04", x.OpensLocal); e != nil {
				return false
			}
			if _, e := time.Parse("2006-01-02T15:04", x.ClosesLocal); e != nil {
				return false
			}
		}
	}
	return p.SelectionPlan == nil || assembly.Valid(p.SelectionPlan.Request)
}
func ready(p Content) bool {
	if strings.TrimSpace(p.Title) == "" || p.Minutes < 1 || len(p.Questions) < 1 || len(p.Groups)+len(p.Users)+len(p.Classes)+len(p.Offerings) == 0 {
		return false
	}
	if len(p.Sections) > 0 {
		n := 0
		for _, s := range p.Sections {
			if strings.TrimSpace(s.Title) == "" {
				return false
			}
			n += len(s.Questions)
		}
		if n != len(p.Questions) {
			return false
		}
	}
	return p.Rules == nil || p.Rules.ResultMode != "scheduled" || p.Rules.ResultLocal != ""
}

// Window resolves the same limits that the attempt module must use, with the
// individual exception overriding the common window. Published content is frozen.
func Window(p Content, user string, zone *time.Location, started time.Time, attempts int, now time.Time) (time.Time, error) {
	opens, closes, minutes, max := p.OpensLocal, p.ClosesLocal, p.Minutes, 1
	if p.Rules != nil {
		max = p.Rules.Attempts
		for _, x := range p.Rules.Exceptions {
			if x.Username == user {
				opens, closes, minutes, max = x.OpensLocal, x.ClosesLocal, x.Minutes, x.Attempts
				break
			}
		}
	}
	a, e := time.ParseInLocation("2006-01-02T15:04", opens, zone)
	if e != nil {
		return time.Time{}, Invalid
	}
	b, e := time.ParseInLocation("2006-01-02T15:04", closes, zone)
	if e != nil || !b.After(a) || now.Before(a) || !now.Before(b) || attempts >= max || minutes < 1 {
		return time.Time{}, Invalid
	}
	if started.IsZero() {
		started = now
	}
	due := started.Add(time.Duration(minutes) * time.Minute)
	if b.Before(due) {
		due = b
	}
	if !now.Before(due) {
		return due, Invalid
	}
	return due, nil
}
func validateBuilderPublication(ctx context.Context, tx *sql.Tx, center string, p Content) error {
	if !ready(p) || !sourceShape(p) {
		return Invalid
	}
	if p.Rules != nil {
		r := p.Rules
		var zone string
		if e := tx.QueryRowContext(ctx, "SELECT timezone FROM centers WHERE slug=$1", center).Scan(&zone); e != nil {
			return e
		}
		loc, e := time.LoadLocation(zone)
		if e != nil {
			return e
		}
		if r.ResultMode == "scheduled" {
			at, e := time.ParseInLocation("2006-01-02T15:04", r.ResultLocal, loc)
			end, _ := time.ParseInLocation("2006-01-02T15:04", p.ClosesLocal, loc)
			if e != nil || at.Before(end) {
				return Invalid
			}
		}
		for _, x := range r.Exceptions {
			a, e1 := time.ParseInLocation("2006-01-02T15:04", x.OpensLocal, loc)
			b, e2 := time.ParseInLocation("2006-01-02T15:04", x.ClosesLocal, loc)
			if e1 != nil || e2 != nil || !b.After(a) {
				return Invalid
			}
			var exists bool
			raw := jsonContent(p)
			if e = tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT FROM exam_audience_members($1,$2::jsonb) m JOIN accounts a ON a.id=m.account_id WHERE a.username=$3)", center, raw, x.Username).Scan(&exists); e != nil {
				return e
			}
			if !exists {
				return Invalid
			}
			if r.ResultMode == "scheduled" {
				at, _ := time.ParseInLocation("2006-01-02T15:04", r.ResultLocal, loc)
				if at.Before(b) {
					return Invalid
				}
			}
		}
	}
	return verifySelectionPlan(ctx, tx, center, p)
}

func orderSections(p Content) Content {
	if len(p.Sections) == 0 {
		return p
	}
	byID := map[string]Selection{}
	for _, q := range p.Questions {
		byID[q.ID] = q
	}
	ordered := []Selection{}
	for _, s := range p.Sections {
		for _, q := range p.Questions {
			for _, id := range s.Questions {
				if id == q.ID {
					ordered = append(ordered, byID[id])
					break
				}
			}
		}
	}
	if len(ordered) == len(p.Questions) {
		p.Questions = ordered
	}
	return p
}

// EffectiveResultSelection preserves the legacy latest-submission default.
func EffectiveResultSelection(p Content) string {
	if p.Rules != nil && p.Rules.ResultSelection == "best" {
		return "best"
	}
	return "latest"
}
