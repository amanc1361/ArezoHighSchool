package marking

import (
	"context"
	"database/sql"
	"math/big"
	"sort"
	"time"
)

const RankingPageSize = 20

type RankTier struct {
	Rank    int     `json:"rank"`
	Count   int     `json:"count"`
	Percent float64 `json:"percent"`
}
type ExamRanking struct {
	ID          string     `json:"id"`
	Title       string     `json:"title"`
	KeyVersion  int        `json:"keyVersion"`
	KeyVersions []int      `json:"keyVersions"`
	AsOf        time.Time  `json:"asOf"`
	Submitted   int        `json:"submitted"`
	Eligible    int        `json:"eligible"`
	Excluded    int        `json:"excluded"`
	Minimum     int        `json:"minimum"`
	Provisional bool       `json:"provisional"`
	Page        int        `json:"page"`
	PageSize    int        `json:"pageSize"`
	Total       int        `json:"total"`
	Items       []RankTier `json:"items"`
}

// Exact rational comparison avoids manufacturing ties from rounded percentages.
func sharedRankTiers(scores []*big.Rat) []RankTier {
	sort.Slice(scores, func(i, j int) bool { return scores[i].Cmp(scores[j]) > 0 })
	out := []RankTier{}
	for i := 0; i < len(scores); {
		j := i + 1
		for j < len(scores) && scores[i].Cmp(scores[j]) == 0 {
			j++
		}
		percent, _ := new(big.Rat).Mul(scores[i], big.NewRat(100, 1)).Float64()
		out = append(out, RankTier{Rank: i + 1, Count: j - i, Percent: percent})
		i = j
	}
	return out
}

func (s Store) Ranking(ctx context.Context, h []byte, c, id string, keyVersion, page int) (ExamRanking, error) {
	v := ExamRanking{ID: id, Minimum: AnalysisMinimum, Page: max(1, page), PageSize: RankingPageSize, Items: []RankTier{}, KeyVersions: []int{0}}
	if !uuid.MatchString(id) {
		return v, Missing
	}
	ctx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	tx, e := s.analysisTx(ctx, h, c)
	if e != nil {
		return v, e
	}
	defer tx.Rollback()
	e = tx.QueryRowContext(ctx, "SELECT content->>'title',transaction_timestamp() FROM exams WHERE center=$1 AND id=$2 AND published_at IS NOT NULL AND deleted_at IS NULL", c, id).Scan(&v.Title, &v.AsOf)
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
	if e = tx.QueryRowContext(ctx, "SELECT count(DISTINCT account_id) FROM exam_attempts WHERE center=$1 AND exam_id=$2 AND submitted_at IS NOT NULL", c, id).Scan(&v.Submitted); e != nil {
		return v, e
	}
	if v.Submitted > 1000 {
		return v, AnalysisLimit
	}
	// Only immutable published projections enter Go. No answers, identities, or
	// mutable marking rows are read. Population and denominator share one RR snapshot.
	rows, e = tx.QueryContext(ctx, `WITH cohort AS (SELECT DISTINCT ON(account_id) id,questions FROM exam_attempts WHERE center=$1 AND exam_id=$2 AND submitted_at IS NOT NULL ORDER BY account_id,submitted_at DESC,number DESC,id DESC)
 SELECT r.payload->>'score100',r.payload->>'points100',r.payload->>'pending',
 (SELECT jsonb_agg(jsonb_build_object('id',question_id,'version',question_version,'points',(content->>'points100')::int)) FROM exam_questions WHERE center=$1 AND exam_id=$2),
 (SELECT jsonb_agg(jsonb_build_object('id',q->>'id','version',q->'version')) FROM jsonb_array_elements(a.questions)q),
 (SELECT jsonb_agg(jsonb_build_object('id',q->>'questionId','score',q->'score100','points',q->'points100')) FROM jsonb_array_elements(r.payload->'rows')q)
 FROM cohort a LEFT JOIN marking_sheets s ON s.center=$1 AND s.attempt_id=a.id
 LEFT JOIN LATERAL(SELECT payload FROM marking_releases WHERE center=s.center AND sheet_id=s.id AND coalesce((payload->>'keyVersion')::int,0)=$3 ORDER BY version DESC LIMIT 1)r ON true`, c, id, keyVersion)
	if e != nil {
		return v, e
	}
	scores := []*big.Rat{}
	for rows.Next() {
		var total, points, pending sql.NullInt64
		var expected, snapshots, items []byte
		if e = rows.Scan(&total, &points, &pending, &expected, &snapshots, &items); e != nil {
			rows.Close()
			return v, e
		}
		if !total.Valid || !points.Valid || !pending.Valid || pending.Int64 != 0 {
			continue
		}
		if _, ok := ValidatedPublishedPercent(expected, snapshots, items, total.Int64, points.Int64); ok {
			scores = append(scores, new(big.Rat).SetFrac(big.NewInt(total.Int64), big.NewInt(points.Int64)))
		}
	}
	e = rows.Err()
	rows.Close()
	if e != nil {
		return v, e
	}
	v.Eligible = len(scores)
	v.Excluded = v.Submitted - v.Eligible
	v.Provisional = v.Excluded > 0
	if v.Eligible >= v.Minimum {
		all := sharedRankTiers(scores)
		v.Total = len(all)
		v.Page = min(v.Page, max(1, (v.Total+v.PageSize-1)/v.PageSize))
		start := (v.Page - 1) * v.PageSize
		v.Items = all[start:min(start+v.PageSize, len(all))]
	} else {
		v.Page = 1
	}
	return v, tx.Commit()
}
