package marking

import (
	"context"
	"database/sql"
	"encoding/json"
	"math"
)

// Operational disclosure floor, not a claim of statistical precision.
const PsychometricMinimum = 30
const PsychometricQuestionLimit = 200

type ItemDiscrimination struct {
	Sample      int      `json:"sample"`
	Correlation *float64 `json:"correlation"`
	Status      string   `json:"status"`
}
type ReliabilityAnalysis struct {
	Sample        int      `json:"sample"`
	Excluded      int      `json:"excluded"`
	Minimum       int      `json:"minimum"`
	QuestionCount int      `json:"questionCount"`
	NoReport      int      `json:"noReport"`
	Unobserved    int      `json:"unobserved"`
	Incompatible  int      `json:"incompatible"`
	NotEvaluated  int      `json:"notEvaluated"`
	Alpha         *float64 `json:"alpha"`
	Status        string   `json:"status"`
}
type psychometricQuestion struct {
	ID      string `json:"id"`
	Version int    `json:"version"`
	Points  int    `json:"points"`
}
type publishedItemScore struct {
	ID     string `json:"id"`
	Score  *int64 `json:"score"`
	Points int64  `json:"points"`
}

// Welford's centered updates avoid subtracting large raw sums of squares.
type pairedMoments struct {
	n                 int
	x, y, m2x, m2y, c float64
}

func (p *pairedMoments) add(x, y float64) {
	p.n++
	dx, dy := x-p.x, y-p.y
	p.x += dx / float64(p.n)
	p.y += dy / float64(p.n)
	p.m2x += dx * (x - p.x)
	p.m2y += dy * (y - p.y)
	p.c += dx * (y - p.y)
}

type psychometricMoments struct {
	total pairedMoments
	items []pairedMoments
}

func newPsychometricMoments(k int) *psychometricMoments {
	return &psychometricMoments{items: make([]pairedMoments, k)}
}
func (p *psychometricMoments) add(scores []float64) {
	total := 0.0
	for _, x := range scores {
		total += x
	}
	p.total.add(total, total)
	for i, x := range scores {
		p.items[i].add(x, total-x)
	}
}
func (p *psychometricMoments) finish() (ReliabilityAnalysis, []ItemDiscrimination) {
	k, n := len(p.items), p.total.n
	v := ReliabilityAnalysis{Sample: n, Minimum: PsychometricMinimum, QuestionCount: k, Status: "available"}
	items := make([]ItemDiscrimination, k)
	base := "available"
	if k < 2 {
		base = "too_few_questions"
	} else if n < PsychometricMinimum {
		base = "insufficient_sample"
	}
	for i, m := range p.items {
		d := ItemDiscrimination{Sample: n, Status: base}
		if base == "available" {
			switch {
			case m.m2x <= 0:
				d.Status = "constant_item"
			case m.m2y <= 0:
				d.Status = "constant_rest"
			default:
				r := m.c / math.Sqrt(m.m2x*m.m2y)
				if math.IsNaN(r) || math.IsInf(r, 0) {
					d.Status = "numeric_error"
				} else {
					r = math.Max(-1, math.Min(1, r))
					d.Correlation = &r
				}
			}
		}
		items[i] = d
	}
	v.Status = base
	if base != "available" {
		return v, items
	}
	if p.total.m2x <= 0 {
		v.Status = "constant_total"
		return v, items
	}
	sum := 0.0
	for _, m := range p.items {
		sum += m.m2x
	}
	alpha := float64(k) / float64(k-1) * (1 - sum/p.total.m2x)
	if math.IsNaN(alpha) || math.IsInf(alpha, 0) {
		v.Status = "numeric_error"
	} else {
		v.Alpha = &alpha
	}
	return v, items
}

// Reject duplicate/missing/replaced snapshots or report rows instead of imputing
// zero. All returned vectors share exactly the same frozen item set and weights.
func completeScoreVector(expected []psychometricQuestion, snapshots []psychometricQuestion, items []publishedItemScore, total, points int64) ([]float64, bool) {
	if len(expected) != len(snapshots) || len(expected) != len(items) {
		return nil, false
	}
	versions := map[string]int{}
	for _, q := range snapshots {
		if _, ok := versions[q.ID]; ok {
			return nil, false
		}
		versions[q.ID] = q.Version
	}
	scores := map[string]publishedItemScore{}
	for _, s := range items {
		if _, ok := scores[s.ID]; ok {
			return nil, false
		}
		scores[s.ID] = s
	}
	vector := make([]float64, len(expected))
	var sum, barms int64
	for i, q := range expected {
		s, ok := scores[q.ID]
		if !ok || versions[q.ID] != q.Version || s.Score == nil || q.Points < 1 || s.Points != int64(q.Points) {
			return nil, false
		}
		vector[i] = float64(*s.Score)
		sum += *s.Score
		barms += s.Points
	}
	return vector, sum == total && barms == points && points > 0
}
func (s Store) psychometrics(ctx context.Context, tx *sql.Tx, c, id string, keyVersion, submitted int) (ReliabilityAnalysis, map[string]ItemDiscrimination, error) {
	v := ReliabilityAnalysis{Minimum: PsychometricMinimum}
	out := map[string]ItemDiscrimination{}
	rows, e := tx.QueryContext(ctx, "SELECT question_id,question_version,(content->>'points100')::int FROM exam_questions WHERE center=$1 AND exam_id=$2 ORDER BY position", c, id)
	if e != nil {
		return v, out, e
	}
	expected := []psychometricQuestion{}
	for rows.Next() {
		var q psychometricQuestion
		if e = rows.Scan(&q.ID, &q.Version, &q.Points); e != nil {
			rows.Close()
			return v, out, e
		}
		expected = append(expected, q)
	}
	e = rows.Err()
	rows.Close()
	if e != nil {
		return v, out, e
	}
	k := len(expected)
	v.QuestionCount = k
	if k > PsychometricQuestionLimit {
		v.Status = "question_limit"
		v.NotEvaluated = submitted
		v.Excluded = submitted
		for _, q := range expected {
			out[q.ID] = ItemDiscrimination{Status: v.Status}
		}
		return v, out, nil
	}
	// Only small scalar score/snapshot projections leave PostgreSQL, never
	// candidate answer bodies, names, guides, or full attempt snapshots.
	rows, e = tx.QueryContext(ctx, `WITH cohort AS (SELECT DISTINCT ON(account_id) id,questions FROM exam_attempts WHERE center=$1 AND exam_id=$2 AND submitted_at IS NOT NULL ORDER BY account_id,submitted_at DESC,number DESC,id DESC)
 SELECT r.payload->>'score100',r.payload->>'points100',r.payload->>'pending',
 (SELECT count(*) FROM exam_question_presentations p JOIN exam_questions q ON q.center=p.center AND q.exam_id=$2 AND q.question_id=p.question_id AND q.question_version=p.question_version WHERE p.center=$1 AND p.attempt_id=a.id),
 coalesce((SELECT jsonb_agg(jsonb_build_object('id',q->>'id','version',q->'version')) FROM jsonb_array_elements(a.questions) q),'[]'::jsonb),
 coalesce((SELECT jsonb_agg(jsonb_build_object('id',q->>'questionId','score',q->'score100','points',q->'points100')) FROM jsonb_array_elements(r.payload->'rows') q),'[]'::jsonb)
 FROM cohort a LEFT JOIN marking_sheets s ON s.center=$1 AND s.attempt_id=a.id
 LEFT JOIN LATERAL (SELECT payload FROM marking_releases r WHERE r.center=s.center AND r.sheet_id=s.id AND coalesce((payload->>'keyVersion')::int,0)=$3 ORDER BY version DESC LIMIT 1) r ON true`, c, id, keyVersion)
	if e != nil {
		return v, out, e
	}
	defer rows.Close()
	moments := newPsychometricMoments(k)
	for rows.Next() {
		var total, points, pending sql.NullInt64
		var observed int
		var rawSnapshots, rawScores []byte
		if e = rows.Scan(&total, &points, &pending, &observed, &rawSnapshots, &rawScores); e != nil {
			return v, out, e
		}
		if !total.Valid || !points.Valid || points.Int64 <= 0 || (pending.Valid && pending.Int64 != 0) {
			v.NoReport++
			continue
		}
		if observed != k {
			v.Unobserved++
			continue
		}
		var snapshots []psychometricQuestion
		var scores []publishedItemScore
		if json.Unmarshal(rawSnapshots, &snapshots) != nil || json.Unmarshal(rawScores, &scores) != nil {
			v.Incompatible++
			continue
		}
		vector, ok := completeScoreVector(expected, snapshots, scores, total.Int64, points.Int64)
		if !ok {
			v.Incompatible++
			continue
		}
		moments.add(vector)
	}
	if e = rows.Err(); e != nil {
		return v, out, e
	}
	stats, discriminations := moments.finish()
	stats.NoReport = v.NoReport
	stats.Unobserved = v.Unobserved
	stats.Incompatible = v.Incompatible
	stats.Excluded = submitted - stats.Sample
	for i, q := range expected {
		out[q.ID] = discriminations[i]
	}
	return stats, out, nil
}
