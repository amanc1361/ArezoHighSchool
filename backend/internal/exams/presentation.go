package exams

import (
	"arezo/internal/questions/questiontype"
	"crypto/sha256"
	"encoding/binary"
	"encoding/json"
	"math/rand"
	"strconv"
	"time"
)

// Presentation is computed once at attempt creation and persisted by its caller.
// It receives only public snapshots, including stable structured option IDs.
func Presentation(p Content, questions []Question, seed string) ([]Question, error) {
	if len(questions) != len(p.Questions) {
		return nil, Invalid
	}
	// A matching count alone cannot establish that these are the frozen versions
	// of this exam. Reject substituted or repeated snapshots before ordering them.
	expected := make(map[string]int, len(p.Questions))
	for _, q := range p.Questions {
		if _, exists := expected[q.ID]; exists {
			return nil, Invalid
		}
		expected[q.ID] = q.Version
	}
	byID := make(map[string]Question, len(questions))
	for _, q := range questions {
		version, exists := expected[q.ID]
		if !exists || version != q.Version {
			return nil, Invalid
		}
		delete(expected, q.ID)
		byID[q.ID] = q
	}
	h := sha256.Sum256([]byte(seed))
	rng := rand.New(rand.NewSource(int64(binary.LittleEndian.Uint64(h[:8]))))
	out := make([]Question, 0, len(questions))
	for _, q := range p.Questions {
		out = append(out, byID[q.ID])
	}
	rules := p.Rules
	if rules == nil {
		return out, nil
	}
	if rules.ShuffleOptions {
		for i, q := range out {
			if q.FixedOptions {
				continue
			}
			switch q.Kind {
			case "":
				q.Choices = append([]string(nil), q.Choices...)
				rng.Shuffle(len(q.Choices), func(a, b int) { q.Choices[a], q.Choices[b] = q.Choices[b], q.Choices[a] })
			case questiontype.SingleChoice, questiontype.MultipleChoice:
				var b questiontype.ChoiceBody
				if json.Unmarshal(q.Body, &b) != nil {
					return nil, Invalid
				}
				if !b.FixedOrder {
					rng.Shuffle(len(b.Options), func(i, j int) { b.Options[i], b.Options[j] = b.Options[j], b.Options[i] })
					q.Body, _ = json.Marshal(b)
					if q.Kind == questiontype.SingleChoice {
						q.Choices = []string{}
						for _, o := range b.Options {
							q.Choices = append(q.Choices, o.Text)
						}
					}
				}
			case questiontype.Matching:
				var b questiontype.MatchBody
				if json.Unmarshal(q.Body, &b) != nil {
					return nil, Invalid
				}
				rng.Shuffle(len(b.Right), func(i, j int) { b.Right[i], b.Right[j] = b.Right[j], b.Right[i] })
				q.Body, _ = json.Marshal(b)
			}
			out[i] = q
		}
	}
	if !rules.ShuffleQuestions {
		return out, nil
	}
	section := map[string]string{}
	for _, s := range p.Sections {
		for _, id := range s.Questions {
			section[id] = s.ID
		}
	}
	type unit struct {
		section   string
		group     string
		questions []Question
	}
	units := []unit{}
	byGroup := map[string]int{}
	for _, q := range out {
		g := q.ID
		if q.Reference != nil {
			g = q.Reference.ID + ":" + strconv.Itoa(q.Reference.Version)
		}
		g = section[q.ID] + "/" + g
		if i, ok := byGroup[g]; ok {
			units[i].questions = append(units[i].questions, q)
		} else {
			byGroup[g] = len(units)
			units = append(units, unit{section: section[q.ID], group: g, questions: []Question{q}})
		}
	}
	keys := []string{""}
	if len(p.Sections) > 0 {
		keys = nil
		for _, s := range p.Sections {
			keys = append(keys, s.ID)
		}
		keys = append(keys, "")
	}
	out = nil
	for _, s := range keys {
		block := []unit{}
		for _, u := range units {
			if u.section == s {
				block = append(block, u)
			}
		}
		rng.Shuffle(len(block), func(i, j int) { block[i], block[j] = block[j], block[i] })
		for _, u := range block {
			out = append(out, u.questions...)
		}
	}
	return out, nil
}
func CanNavigate(r *Rules, current, target int) bool {
	return target >= 0 && (r == nil || r.Backtracking || target >= current)
}
func ResultAvailable(p Content, zone *time.Location, now time.Time, allMarked bool, released bool) bool {
	if !allMarked {
		return false
	}
	if p.Rules == nil || p.Rules.ResultMode == "manual" {
		return released
	}
	if p.Rules.ResultMode == "scheduled" {
		at, e := time.ParseInLocation("2006-01-02T15:04", p.Rules.ResultLocal, zone)
		return e == nil && !now.Before(at)
	}
	due, e := time.ParseInLocation("2006-01-02T15:04", p.ClosesLocal, zone)
	if e != nil {
		return false
	}
	for _, x := range p.Rules.Exceptions {
		v, e := time.ParseInLocation("2006-01-02T15:04", x.ClosesLocal, zone)
		if e != nil {
			return false
		}
		if v.After(due) {
			due = v
		}
	}
	return !now.Before(due)
}

// Marking preserves the distinction between pending manual marks and zero.
func ApplyMarking(p Scoring, result questiontype.Result, answered bool) questiontype.Result {
	if result.Score100 == nil || p.Method != "penalty" {
		return result
	}
	score := *result.Score100
	if !answered {
		score = p.Blank100
	} else if score == 0 {
		score = p.Wrong100
	}
	result.Score100 = &score
	return result
}
