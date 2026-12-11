package marking

import (
	"arezo/internal/access"
	"arezo/internal/exams"
	"arezo/internal/questions/questiontype"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"time"
)

var AnalysisLimit = errors.New("analysis cohort exceeds 1000")

const AnalysisMinimum = 10

type AnalysisExam struct {
	ID    string `json:"id"`
	Title string `json:"title"`
}
type AnalysisCatalog struct {
	Items []AnalysisExam `json:"items"`
	Total int            `json:"total"`
	Page  int            `json:"page"`
}
type QuestionAnalysis struct {
	Discrimination ItemDiscrimination `json:"discrimination"`
	Rubric         *RubricAnalysis    `json:"rubric,omitempty"`
	Options        []OptionAnalysis   `json:"options"`
	ID             string             `json:"id"`
	Version        int                `json:"version"`
	Prompt         string             `json:"prompt"`
	Kind           questiontype.Kind  `json:"kind"`
	Points100      int                `json:"points100"`
	Observed       int                `json:"observed"`
	Excluded       int                `json:"excluded"`
	Answered       int                `json:"answered"`
	Blank          int                `json:"blank"`
	Correct        int                `json:"correct"`
	Wrong          int                `json:"wrong"`
	Partial        int                `json:"partial"`
	Pending        int                `json:"pending"`
	Evaluated      int                `json:"evaluated"`
	CorrectPercent *float64           `json:"correctPercent"`
	MeanPercent    *float64           `json:"meanPercent"`
}
type ExamAnalysis struct {
	Reliability       ReliabilityAnalysis `json:"reliability"`
	Scores            ScoreDistribution   `json:"scores"`
	ID                string              `json:"id"`
	Title             string              `json:"title"`
	KeyVersion        int                 `json:"keyVersion"`
	KeyVersions       []int               `json:"keyVersions"`
	Minimum           int                 `json:"minimum"`
	Started           int                 `json:"started"`
	Submitted         int                 `json:"submitted"`
	Attempts          int                 `json:"attempts"`
	Active            int                 `json:"active"`
	AwaitingExpiry    int                 `json:"awaitingExpiry"`
	RepeatSubmissions int                 `json:"repeatSubmissions"`
	Questions         []QuestionAnalysis  `json:"questions"`
	Total             int                 `json:"total"`
	Page              int                 `json:"page"`
	PageSize          int                 `json:"pageSize"`
}

func (s Store) analysisTx(ctx context.Context, h []byte, c string) (*sql.Tx, error) {
	tx, e := s.DB.BeginTx(ctx, &sql.TxOptions{Isolation: sql.LevelRepeatableRead})
	if e != nil {
		return nil, e
	}
	if _, e = tx.ExecContext(ctx, "SET LOCAL statement_timeout='10s'"); e == nil {
		_, e = access.Require(ctx, tx, h, c, "questions.analyze")
	}
	if e != nil {
		tx.Rollback()
		return nil, e
	}
	return tx, nil
}
func (s Store) AnalysisCatalog(ctx context.Context, h []byte, c string, page int) (AnalysisCatalog, error) {
	v := AnalysisCatalog{Items: []AnalysisExam{}, Page: page}
	if v.Page < 1 {
		v.Page = 1
	}
	tx, e := s.analysisTx(ctx, h, c)
	if e != nil {
		return v, e
	}
	defer tx.Rollback()
	e = tx.QueryRowContext(ctx, "SELECT count(*) FROM exams WHERE center=$1 AND published_at IS NOT NULL AND deleted_at IS NULL", c).Scan(&v.Total)
	if e != nil {
		return v, e
	}
	rows, e := tx.QueryContext(ctx, "SELECT id,content->>'title' FROM exams WHERE center=$1 AND published_at IS NOT NULL AND deleted_at IS NULL ORDER BY published_at DESC,id LIMIT 20 OFFSET $2", c, (v.Page-1)*20)
	if e != nil {
		return v, e
	}
	defer rows.Close()
	for rows.Next() {
		var x AnalysisExam
		if e = rows.Scan(&x.ID, &x.Title); e != nil {
			return v, e
		}
		v.Items = append(v.Items, x)
	}
	if e = rows.Err(); e != nil {
		return v, e
	}
	rows.Close()
	return v, tx.Commit()
}

// Latest submitted attempt per learner; a new active retry cannot hide it.
const analysisCohort = `WITH cohort AS (SELECT DISTINCT ON(account_id) id,answers FROM exam_attempts WHERE center=$1 AND exam_id=$2 AND submitted_at IS NOT NULL ORDER BY account_id,submitted_at DESC,number DESC,id DESC) `

func (s Store) Analysis(ctx context.Context, h []byte, c, id string, keyVersion, page int) (ExamAnalysis, error) {
	ctx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	v := ExamAnalysis{ID: id, Minimum: AnalysisMinimum, Page: page, PageSize: 20, Questions: []QuestionAnalysis{}, KeyVersions: []int{0}}
	if v.Page < 1 {
		v.Page = 1
	}
	if !uuid.MatchString(id) {
		return v, Missing
	}
	tx, e := s.analysisTx(ctx, h, c)
	if e != nil {
		return v, e
	}
	defer tx.Rollback()
	e = tx.QueryRowContext(ctx, "SELECT content->>'title' FROM exams WHERE center=$1 AND id=$2 AND published_at IS NOT NULL AND deleted_at IS NULL", c, id).Scan(&v.Title)
	if e == sql.ErrNoRows {
		return v, Missing
	}
	if e != nil {
		return v, e
	}
	rows, e := tx.QueryContext(ctx, "SELECT version FROM marking_key_versions WHERE center=$1 AND exam_id=$2 ORDER BY version", c, id)
	if e != nil {
		return v, e
	}
	for rows.Next() {
		var n int
		if e = rows.Scan(&n); e != nil {
			rows.Close()
			return v, e
		}
		v.KeyVersions = append(v.KeyVersions, n)
	}
	e = rows.Err()
	rows.Close()
	if e != nil {
		return v, e
	}
	if keyVersion < 0 {
		keyVersion = v.KeyVersions[len(v.KeyVersions)-1]
	}
	valid := false
	for _, n := range v.KeyVersions {
		if n == keyVersion {
			valid = true
		}
	}
	if !valid {
		return v, Invalid
	}
	v.KeyVersion = keyVersion
	e = tx.QueryRowContext(ctx, `SELECT count(DISTINCT account_id),count(DISTINCT account_id) FILTER(WHERE submitted_at IS NOT NULL),count(*),count(*) FILTER(WHERE submitted_at IS NULL AND due_at>statement_timestamp()),count(*) FILTER(WHERE submitted_at IS NULL AND due_at<=statement_timestamp()),count(*) FILTER(WHERE submitted_at IS NOT NULL)-count(DISTINCT account_id) FILTER(WHERE submitted_at IS NOT NULL) FROM exam_attempts WHERE center=$1 AND exam_id=$2`, c, id).Scan(&v.Started, &v.Submitted, &v.Attempts, &v.Active, &v.AwaitingExpiry, &v.RepeatSubmissions)
	if e != nil {
		return v, e
	}
	if v.Submitted > 1000 {
		return v, AnalysisLimit
	}
	if e = tx.QueryRowContext(ctx, "SELECT count(*) FROM exam_questions WHERE center=$1 AND exam_id=$2", c, id).Scan(&v.Total); e != nil {
		return v, e
	}
	rows, e = tx.QueryContext(ctx, "SELECT question_id,question_version,content FROM exam_questions WHERE center=$1 AND exam_id=$2 ORDER BY position LIMIT 20 OFFSET $3", c, id, (v.Page-1)*20)
	if e != nil {
		return v, e
	}
	questions := []exams.Question{}
	for rows.Next() {
		var q exams.Question
		var raw []byte
		if e = rows.Scan(&q.ID, &q.Version, &raw); e != nil {
			rows.Close()
			return v, e
		}
		if e = json.Unmarshal(raw, &q); e != nil {
			rows.Close()
			return v, e
		}
		questions = append(questions, normalizedQuestion(q))
	}
	e = rows.Err()
	rows.Close()
	if e != nil {
		return v, e
	}
	v.Scores, e = s.scoreDistribution(ctx, tx, c, id, keyVersion, v.Submitted)
	if e != nil {
		return v, e
	}
	reliability, discriminations, err := s.psychometrics(ctx, tx, c, id, keyVersion, v.Submitted)
	if err != nil {
		return v, err
	}
	v.Reliability = reliability
	for _, q := range questions {
		a := QuestionAnalysis{ID: q.ID, Version: q.Version, Prompt: q.Prompt, Kind: q.Kind, Points100: q.Points100, Options: optionDistribution(q), Discrimination: discriminations[q.ID]}
		// Read only the active page's answers and immutable, matching-key releases.
		// Never initialize marking sheets or expose candidate identities/private keys.
		rows, e = tx.QueryContext(ctx, analysisCohort+`SELECT coalesce(a.answers->($3::text),'null'::jsonb),grade.value->>'score100'
   FROM cohort a JOIN exam_question_presentations p ON p.center=$1 AND p.attempt_id=a.id AND p.question_id=$3::uuid AND p.question_version=$4
   LEFT JOIN marking_sheets s ON s.center=$1 AND s.attempt_id=a.id
   LEFT JOIN LATERAL (SELECT payload FROM marking_releases r WHERE r.center=s.center AND r.sheet_id=s.id AND coalesce((payload->>'keyVersion')::int,0)=$5 ORDER BY version DESC LIMIT 1) r ON true
   LEFT JOIN LATERAL (SELECT value FROM jsonb_array_elements(r.payload->'rows') WHERE value->>'questionId'=$3::text) grade ON true`, c, id, q.ID, q.Version, keyVersion)
		if e != nil {
			return v, e
		}
		sum := 0
		for rows.Next() {
			var raw []byte
			var score sql.NullInt64
			if e = rows.Scan(&raw, &score); e != nil {
				rows.Close()
				return v, e
			}
			a.Observed++
			countOptions(a.Options, raw)
			hasAnswer := answered(q.Kind, raw)
			if hasAnswer {
				a.Answered++
			} else {
				a.Blank++
			}
			if score.Valid {
				a.Evaluated++
				sum += int(score.Int64)
			}
			if !hasAnswer {
				continue
			}
			if !score.Valid {
				a.Pending++
				continue
			}
			if !manual(q.Kind) {
				if int(score.Int64) == q.Points100 {
					a.Correct++
				} else if score.Int64 <= 0 {
					a.Wrong++
				} else {
					a.Partial++
				}
			}
		}
		e = rows.Err()
		rows.Close()
		if e != nil {
			return v, e
		}
		optionPercentages(a.Options, a.Observed)
		a.Excluded = v.Submitted - a.Observed
		if a.Evaluated >= AnalysisMinimum && a.Points100 > 0 {
			x := float64(sum) * 100 / float64(a.Evaluated*a.Points100)
			a.MeanPercent = &x
		}
		if !manual(q.Kind) && a.Observed >= AnalysisMinimum && a.Pending == 0 {
			x := float64(a.Correct) * 100 / float64(a.Observed)
			a.CorrectPercent = &x
		}
		if manual(q.Kind) {
			a.Rubric, e = s.rubricAnalysis(ctx, tx, c, id, q, keyVersion, a.Observed)
			if e != nil {
				return v, e
			}
		}
		v.Questions = append(v.Questions, a)
	}
	return v, tx.Commit()
}
