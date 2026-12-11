package marking

import (
	"arezo/internal/access"
	"arezo/internal/exams"
	"context"
	"database/sql"
	"encoding/json"
	"math/big"
	"sort"
	"time"
)

// AttemptResult contains only this candidate's immutable, published totals.
type AttemptResult struct {
	ID            string    `json:"id"`
	Number        int       `json:"number"`
	SubmittedAt   time.Time `json:"submittedAt"`
	Available     bool      `json:"available"`
	ReportVersion int       `json:"reportVersion"`
	Score100      *int64    `json:"score100"`
	Points100     int64     `json:"points100"`
	Percent       *float64  `json:"percent"`
}
type AttemptSelectionResult struct {
	ExamID      string          `json:"examId"`
	Title       string          `json:"title"`
	Policy      string          `json:"policy"`
	KeyVersion  int             `json:"keyVersion"`
	Submitted   int             `json:"submitted"`
	Published   int             `json:"published"`
	Pending     int             `json:"pending"`
	Provisional bool            `json:"provisional"`
	Status      string          `json:"status"`
	Selected    *AttemptResult  `json:"selected"`
	Attempts    []AttemptResult `json:"attempts"`
}

func chooseAttemptResult(policy string, attempts []AttemptResult) *AttemptResult {
	// Stable ties use the same latest-submission ordering as the existing reports.
	sort.Slice(attempts, func(i, j int) bool {
		a, b := attempts[i], attempts[j]
		if !a.SubmittedAt.Equal(b.SubmittedAt) {
			return a.SubmittedAt.After(b.SubmittedAt)
		}
		if a.Number != b.Number {
			return a.Number > b.Number
		}
		return a.ID > b.ID
	})
	var chosen *AttemptResult
	for i := range attempts {
		a := attempts[i]
		if !a.Available || a.Score100 == nil || a.Points100 <= 0 {
			if policy == "latest" {
				return nil
			}
			continue
		}
		if chosen == nil {
			chosen = &a
		} else {
			x := new(big.Rat).SetFrac(big.NewInt(*a.Score100), big.NewInt(a.Points100))
			y := new(big.Rat).SetFrac(big.NewInt(*chosen.Score100), big.NewInt(chosen.Points100))
			if x.Cmp(y) > 0 {
				chosen = &a
			}
		}
		if policy == "latest" {
			break
		}
	}
	return chosen
}
func (s Store) SelectedResult(ctx context.Context, h []byte, c, exam string) (AttemptSelectionResult, error) {
	out := AttemptSelectionResult{ExamID: exam, Policy: "latest", Status: "no_submissions", Attempts: []AttemptResult{}}
	if !uuid.MatchString(exam) {
		return out, Missing
	}
	ctx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	var account int64
	e = tx.QueryRowContext(ctx, `SELECT m.account_id FROM sessions s JOIN memberships m USING(account_id,center) JOIN roles r ON r.code=m.role WHERE s.token_hash=$1 AND s.center=$2 AND s.expires_at>clock_timestamp() AND m.active AND m.deleted_at IS NULL AND m.role='student' AND r.deleted_at IS NULL FOR SHARE OF m`, h, c).Scan(&account)
	if e == sql.ErrNoRows {
		return out, access.Denied
	}
	if e != nil {
		return out, e
	}
	var content []byte
	e = tx.QueryRowContext(ctx, `SELECT e.content FROM exams e WHERE e.center=$1 AND e.id=$2 AND e.deleted_at IS NULL AND e.published_at IS NOT NULL AND EXISTS(SELECT FROM exam_audience_members(e.center,e.content) m WHERE m.account_id=$3) FOR SHARE OF e`, c, exam, account).Scan(&content)
	if e == sql.ErrNoRows {
		return out, Missing
	}
	if e != nil {
		return out, e
	}
	var config exams.Content
	if e = json.Unmarshal(content, &config); e != nil {
		return out, e
	}
	out.Title = config.Title
	out.Policy = exams.EffectiveResultSelection(config)
	ids, e := tx.QueryContext(ctx, `SELECT s.id FROM exam_attempts a JOIN marking_sheets s ON s.center=a.center AND s.attempt_id=a.id WHERE a.center=$1 AND a.exam_id=$2 AND a.account_id=$3 AND a.submitted_at IS NOT NULL ORDER BY a.submitted_at DESC,a.number DESC,a.id DESC LIMIT 11`, c, exam, account)
	if e != nil {
		return out, e
	}
	sheets := []string{}
	for ids.Next() {
		var id string
		if e = ids.Scan(&id); e != nil {
			ids.Close()
			return out, e
		}
		sheets = append(sheets, id)
	}
	e = ids.Err()
	ids.Close()
	if e != nil {
		return out, e
	}
	if len(sheets) > 10 {
		return out, Invalid
	}
	// Like Candidate, use row locks with read-committed so concurrent first reads
	// can initialize safely. The final projection is a single MVCC statement.
	// Preserve Candidate's existing after-due/scheduled release behavior, scoped
	// to this account. Regrading publication holds remain enforced by automatic.
	for _, id := range sheets {
		r, e := load(ctx, tx, c, id)
		if e != nil {
			return out, e
		}
		if e = initialize(ctx, tx, c, &r); e != nil {
			return out, e
		}
		if e = automatic(ctx, tx, c, &r); e != nil {
			return out, e
		}
	}
	if e = tx.QueryRowContext(ctx, "SELECT coalesce(max(version),0) FROM marking_key_versions WHERE center=$1 AND exam_id=$2", c, exam).Scan(&out.KeyVersion); e != nil {
		return out, e
	}
	rows, e := tx.QueryContext(ctx, `SELECT a.id,a.number,a.submitted_at,coalesce(r.version,0),r.payload->>'score100',r.payload->>'points100',r.payload->>'pending',
 (SELECT jsonb_agg(jsonb_build_object('id',question_id,'version',question_version,'points',(content->>'points100')::int)) FROM exam_questions WHERE center=a.center AND exam_id=a.exam_id),
 (SELECT jsonb_agg(jsonb_build_object('id',x->>'id','version',x->'version')) FROM jsonb_array_elements(a.questions)x),
 (SELECT jsonb_agg(jsonb_build_object('id',x->>'questionId','score',x->'score100','points',x->'points100')) FROM jsonb_array_elements(r.payload->'rows')x)
 FROM exam_attempts a JOIN marking_sheets s ON s.center=a.center AND s.attempt_id=a.id
 LEFT JOIN LATERAL(SELECT version,payload FROM marking_releases WHERE center=s.center AND sheet_id=s.id AND coalesce((payload->>'keyVersion')::int,0)=$4 ORDER BY version DESC LIMIT 1)r ON true
 WHERE a.center=$1 AND a.exam_id=$2 AND a.account_id=$3 AND a.submitted_at IS NOT NULL ORDER BY a.submitted_at DESC,a.number DESC,a.id DESC`, c, exam, account, out.KeyVersion)
	if e != nil {
		return out, e
	}
	defer rows.Close()
	for rows.Next() {
		var a AttemptResult
		var total, points, pending sql.NullInt64
		var version int
		var expected, snapshots, items []byte
		if e = rows.Scan(&a.ID, &a.Number, &a.SubmittedAt, &version, &total, &points, &pending, &expected, &snapshots, &items); e != nil {
			return out, e
		}
		if total.Valid && points.Valid && pending.Valid && pending.Int64 == 0 {
			if percent, ok := ValidatedPublishedPercent(expected, snapshots, items, total.Int64, points.Int64); ok {
				a.Available = true
				a.ReportVersion = version
				a.Score100 = &total.Int64
				a.Points100 = points.Int64
				a.Percent = &percent
				out.Published++
			}
		}
		out.Attempts = append(out.Attempts, a)
	}
	if e = rows.Err(); e != nil {
		return out, e
	}
	rows.Close()
	out.Submitted = len(out.Attempts)
	out.Pending = out.Submitted - out.Published
	out.Selected = chooseAttemptResult(out.Policy, out.Attempts)
	if out.Selected != nil {
		out.Status = "available"
		out.Provisional = out.Policy == "best" && out.Pending > 0
	} else if out.Submitted > 0 {
		out.Status = "awaiting_publication"
	}
	return out, tx.Commit()
}
