package marking

import (
	"arezo/internal/exams"
	"arezo/internal/questions/questiontype"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"sort"
)

var RubricLimit = errors.New("analysis has more than 10 rubric definitions for one question version")

// Only these fields are retained; model answers and criterion guides never
// enter analytical evidence or the candidate's Report payload.
type releaseCriterion struct {
	ID        string `json:"id"`
	Title     string `json:"title"`
	Points100 int    `json:"points100"`
	Score100  int    `json:"score100"`
}
type criterionDefinition struct {
	ID        string `json:"id"`
	Title     string `json:"title"`
	Points100 int    `json:"points100"`
}

func rubricSnapshot(q exams.Question, key json.RawMessage, m Mark) ([]releaseCriterion, string) {
	if !manual(q.Kind) || m.Score100 == nil {
		return nil, ""
	}
	parsed, e := questiontype.Parse(questiontype.Spec{Version: q.FormatVersion, Kind: q.Kind, Prompt: q.Prompt, Points100: q.Points100, Body: q.Body, Key: key})
	if e != nil {
		return nil, ""
	}
	result, e := parsed.Assess(m.Criteria)
	if e != nil || result.Score100 == nil || *result.Score100 != *m.Score100 {
		return nil, ""
	}
	var rubric questiontype.WrittenKey
	if json.Unmarshal(key, &rubric) != nil {
		return nil, ""
	}
	rows := []releaseCriterion{}
	definitions := []criterionDefinition{}
	// Canonical identity is independent of incidental authoring order.
	sort.Slice(rubric.Criteria, func(i, j int) bool { return rubric.Criteria[i].ID < rubric.Criteria[j].ID })
	for _, c := range rubric.Criteria {
		rows = append(rows, releaseCriterion{c.ID, c.Title, c.Points100, m.Criteria[c.ID]})
		definitions = append(definitions, criterionDefinition{c.ID, c.Title, c.Points100})
	}
	raw, _ := json.Marshal(definitions)
	hash := sha256.Sum256(raw)
	return rows, hex.EncodeToString(hash[:])
}
func captureReleaseRubrics(ctx context.Context, tx *sql.Tx, c string, r *record, version int) error {
	for _, q := range r.questions {
		if !manual(q.Kind) {
			continue
		}
		for _, m := range r.sheet.Marks {
			if m.QuestionID != q.ID {
				continue
			}
			raw, _, e := key(ctx, tx, c, r.attemptID, q.ID)
			if e != nil {
				return e
			}
			criteria, hash := rubricSnapshot(q, raw, m)
			// Legacy totals without complete explicit criteria stay unknown.
			if len(criteria) == 0 {
				continue
			}
			payload, _ := json.Marshal(criteria)
			if _, e = tx.ExecContext(ctx, `INSERT INTO marking_release_rubrics(center,sheet_id,release_version,question_id,question_version,definition_hash,criteria) VALUES($1,$2,$3,$4,$5,$6,$7)`, c, r.sheet.ID, version, q.ID, q.Version, hash, string(payload)); e != nil {
				return e
			}
		}
	}
	return nil
}

type CriterionAnalysis struct {
	ID           string   `json:"id"`
	Title        string   `json:"title"`
	Points100    int      `json:"points100"`
	Zero         int      `json:"zero"`
	Partial      int      `json:"partial"`
	Full         int      `json:"full"`
	MeanScore100 *float64 `json:"meanScore100"`
	MeanPercent  *float64 `json:"meanPercent"`
}
type RubricGroup struct {
	ID       string              `json:"id"`
	Sample   int                 `json:"sample"`
	Criteria []CriterionAnalysis `json:"criteria"`
	sums     []int
}
type RubricAnalysis struct {
	Captured    int           `json:"captured"`
	Unavailable int           `json:"unavailable"`
	Groups      []RubricGroup `json:"groups"`
}

func (s Store) rubricAnalysis(ctx context.Context, tx *sql.Tx, c, id string, q exams.Question, keyVersion, observed int) (*RubricAnalysis, error) {
	v := &RubricAnalysis{Unavailable: observed, Groups: []RubricGroup{}}
	rows, e := tx.QueryContext(ctx, analysisCohort+`SELECT z.definition_hash,z.criteria
 FROM cohort a JOIN exam_question_presentations p ON p.center=$1 AND p.attempt_id=a.id AND p.question_id=$3::uuid AND p.question_version=$4
 JOIN marking_sheets s ON s.center=$1 AND s.attempt_id=a.id
 JOIN LATERAL (SELECT version FROM marking_releases r WHERE r.center=s.center AND r.sheet_id=s.id AND coalesce((payload->>'keyVersion')::int,0)=$5 ORDER BY version DESC LIMIT 1) r ON true
 JOIN marking_release_rubrics z ON z.center=s.center AND z.sheet_id=s.id AND z.release_version=r.version AND z.question_id=$3::uuid AND z.question_version=$4`, c, id, q.ID, q.Version, keyVersion)
	if e != nil {
		return nil, e
	}
	defer rows.Close()
	groups := map[string]int{}
	for rows.Next() {
		var hash string
		var raw []byte
		if e = rows.Scan(&hash, &raw); e != nil {
			return nil, e
		}
		var criteria []releaseCriterion
		if e = json.Unmarshal(raw, &criteria); e != nil {
			return nil, e
		}
		index, ok := groups[hash]
		if !ok {
			if len(v.Groups) >= 10 {
				return nil, RubricLimit
			}
			index = len(v.Groups)
			groups[hash] = index
			g := RubricGroup{ID: hash, Criteria: []CriterionAnalysis{}, sums: make([]int, len(criteria))}
			for _, x := range criteria {
				g.Criteria = append(g.Criteria, CriterionAnalysis{ID: x.ID, Title: x.Title, Points100: x.Points100})
			}
			v.Groups = append(v.Groups, g)
		}
		g := &v.Groups[index]
		g.Sample++
		v.Captured++
		for i, x := range criteria {
			g.sums[i] += x.Score100
			if x.Score100 == 0 {
				g.Criteria[i].Zero++
			} else if x.Score100 == x.Points100 {
				g.Criteria[i].Full++
			} else {
				g.Criteria[i].Partial++
			}
		}
	}
	if e = rows.Err(); e != nil {
		return nil, e
	}
	v.Unavailable = observed - v.Captured
	for i := range v.Groups {
		g := &v.Groups[i]
		if g.Sample < AnalysisMinimum {
			continue
		}
		for j := range g.Criteria {
			a := &g.Criteria[j]
			mean := float64(g.sums[j]) / float64(g.Sample)
			percent := mean * 100 / float64(a.Points100)
			a.MeanScore100 = &mean
			a.MeanPercent = &percent
		}
	}
	sort.Slice(v.Groups, func(i, j int) bool { return v.Groups[i].ID < v.Groups[j].ID })
	return v, nil
}
