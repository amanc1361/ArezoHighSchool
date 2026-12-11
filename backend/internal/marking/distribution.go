package marking

import (
	"arezo/internal/exams"
	"arezo/internal/questions/questiontype"
	"context"
	"database/sql"
	"encoding/json"
)

// Counts use the same presentation cohort as the parent question. Option IDs
// are stable across each attempt's shuffle; no private key enters this type.
type OptionAnalysis struct {
	ID      string   `json:"id"`
	Text    string   `json:"text"`
	Count   int      `json:"count"`
	Percent *float64 `json:"percent"`
}
type ScoreBand struct {
	ID      string   `json:"id"`
	Count   int      `json:"count"`
	Percent *float64 `json:"percent"`
}
type ScoreDistribution struct {
	Released    int         `json:"released"`
	Pending     int         `json:"pending"`
	MeanPercent *float64    `json:"meanPercent"`
	Bands       []ScoreBand `json:"bands"`
}

func optionDistribution(q exams.Question) []OptionAnalysis {
	out := []OptionAnalysis{}
	if q.Kind != questiontype.SingleChoice && q.Kind != questiontype.MultipleChoice {
		return out
	}
	var body questiontype.ChoiceBody
	if json.Unmarshal(q.Body, &body) != nil {
		return out
	}
	for _, o := range body.Options {
		out = append(out, OptionAnalysis{ID: o.ID, Text: o.Text})
	}
	return out
}
func countOptions(options []OptionAnalysis, raw json.RawMessage) {
	if len(options) == 0 {
		return
	}
	var answer questiontype.ChoiceAnswer
	if json.Unmarshal(raw, &answer) != nil {
		return
	}
	selected := map[string]bool{}
	for _, id := range answer.Selected {
		selected[id] = true
	}
	for n := range options {
		if selected[options[n].ID] {
			options[n].Count++
		}
	}
}
func optionPercentages(options []OptionAnalysis, observed int) {
	if observed < AnalysisMinimum {
		return
	}
	for n := range options {
		p := float64(options[n].Count) * 100 / float64(observed)
		options[n].Percent = &p
	}
}
func newScoreDistribution() ScoreDistribution {
	return ScoreDistribution{Bands: []ScoreBand{{ID: "negative"}, {ID: "zero-to-25"}, {ID: "25-to-50"}, {ID: "50-to-75"}, {ID: "75-to-100"}, {ID: "above-100"}}}
}
func scoreBand(score, points int64) int {
	switch {
	case score < 0:
		return 0
	case score*4 < points:
		return 1
	case score*2 < points:
		return 2
	case score*4 < points*3:
		return 3
	case score <= points:
		return 4
	default:
		return 5
	}
}
func (s Store) scoreDistribution(ctx context.Context, tx *sql.Tx, c, id string, keyVersion, submitted int) (ScoreDistribution, error) {
	v := newScoreDistribution()
	// Whole-report distribution deliberately does not require per-question
	// presentation coverage. It uses complete immutable published totals only.
	rows, e := tx.QueryContext(ctx, analysisCohort+`SELECT r.payload->>'score100',r.payload->>'points100',r.payload->>'pending'
 FROM cohort a LEFT JOIN marking_sheets s ON s.center=$1 AND s.attempt_id=a.id
 LEFT JOIN LATERAL (SELECT payload FROM marking_releases r WHERE r.center=s.center AND r.sheet_id=s.id AND coalesce((payload->>'keyVersion')::int,0)=$3 ORDER BY version DESC LIMIT 1) r ON true`, c, id, keyVersion)
	if e != nil {
		return v, e
	}
	defer rows.Close()
	sum := 0.0
	for rows.Next() {
		var score, points, pending sql.NullInt64
		if e = rows.Scan(&score, &points, &pending); e != nil {
			return v, e
		}
		if !score.Valid || !points.Valid || points.Int64 <= 0 || (pending.Valid && pending.Int64 != 0) {
			continue
		}
		v.Released++
		sum += float64(score.Int64) * 100 / float64(points.Int64)
		v.Bands[scoreBand(score.Int64, points.Int64)].Count++
	}
	if e = rows.Err(); e != nil {
		return v, e
	}
	v.Pending = submitted - v.Released
	if v.Released >= AnalysisMinimum {
		mean := sum / float64(v.Released)
		v.MeanPercent = &mean
		for n := range v.Bands {
			p := float64(v.Bands[n].Count) * 100 / float64(v.Released)
			v.Bands[n].Percent = &p
		}
	}
	return v, nil
}
