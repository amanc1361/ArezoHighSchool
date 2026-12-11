package marking

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"math"
	"sort"
	"strings"
	"time"
	"unicode/utf8"
)

var GroupComparisonLimit = errors.New("group comparison exceeds 200 definitions or question versions")

const GroupComparisonPageSize = 10
const GroupComparisonDefinitions = 200

type frozenGroup struct {
	ID    string `json:"id"`
	Title string `json:"title"`
}
type ComparisonGroup struct {
	Variant       int      `json:"variant"`
	ID            string   `json:"id"`
	Title         string   `json:"title"`
	Ungrouped     bool     `json:"ungrouped"`
	Participants  int      `json:"participants"`
	Released      int      `json:"released"`
	Pending       int      `json:"pending"`
	MeanPercent   *float64 `json:"meanPercent"`
	StdDevPercent *float64 `json:"stdDevPercent"`
	moments       pairedMoments
}
type GroupComparison struct {
	ID          string            `json:"id"`
	Title       string            `json:"title"`
	KeyVersion  int               `json:"keyVersion"`
	KeyVersions []int             `json:"keyVersions"`
	Submitted   int               `json:"submitted"`
	Snapshotted int               `json:"snapshotted"`
	Unknown     int               `json:"unknown"`
	Overlapping int               `json:"overlapping"`
	Minimum     int               `json:"minimum"`
	Page        int               `json:"page"`
	PageSize    int               `json:"pageSize"`
	Total       int               `json:"total"`
	Items       []ComparisonGroup `json:"items"`
}

func comparisonGroupID(g frozenGroup) string {
	raw, _ := json.Marshal(g)
	h := sha256.Sum256(raw)
	return hex.EncodeToString(h[:])
}
func readFrozenGroups(raw []byte) ([]frozenGroup, bool) {
	if len(raw) == 0 || string(raw) == "null" {
		return nil, false
	}
	var groups []frozenGroup
	if json.Unmarshal(raw, &groups) != nil || groups == nil {
		return nil, false
	}
	seen := map[string]bool{}
	for _, g := range groups {
		if !uuid.MatchString(g.ID) || strings.TrimSpace(g.Title) == "" || utf8.RuneCountInString(g.Title) > 120 || seen[g.ID] {
			return nil, false
		}
		seen[g.ID] = true
	}
	return groups, true
}
func (s Store) GroupComparison(ctx context.Context, h []byte, c, id string, keyVersion, page int) (GroupComparison, error) {
	ctx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	v := GroupComparison{ID: id, Minimum: AnalysisMinimum, Page: page, PageSize: GroupComparisonPageSize, Items: []ComparisonGroup{}, KeyVersions: []int{0}}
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
	if e = tx.QueryRowContext(ctx, "SELECT count(DISTINCT account_id) FROM exam_attempts WHERE center=$1 AND exam_id=$2 AND submitted_at IS NOT NULL", c, id).Scan(&v.Submitted); e != nil {
		return v, e
	}
	if v.Submitted > 1000 {
		return v, AnalysisLimit
	}
	rows, e = tx.QueryContext(ctx, "SELECT question_id,question_version,(content->>'points100')::int FROM exam_questions WHERE center=$1 AND exam_id=$2 ORDER BY position", c, id)
	if e != nil {
		return v, e
	}
	expected := []psychometricQuestion{}
	for rows.Next() {
		var q psychometricQuestion
		if e = rows.Scan(&q.ID, &q.Version, &q.Points); e != nil {
			rows.Close()
			return v, e
		}
		expected = append(expected, q)
	}
	e = rows.Err()
	rows.Close()
	if e != nil {
		return v, e
	}
	if len(expected) > 200 {
		return v, GroupComparisonLimit
	}
	// Same latest-submission rule as analysis; raw candidate answers never leave
	// PostgreSQL. Scores must match the frozen full form, including its weights.
	rows, e = tx.QueryContext(ctx, `WITH cohort AS (SELECT DISTINCT ON(account_id) id,questions FROM exam_attempts WHERE center=$1 AND exam_id=$2 AND submitted_at IS NOT NULL ORDER BY account_id,submitted_at DESC,number DESC,id DESC)
 SELECT z.groups,r.payload->>'score100',r.payload->>'points100',r.payload->>'pending',
 coalesce((SELECT jsonb_agg(jsonb_build_object('id',q->>'id','version',q->'version')) FROM jsonb_array_elements(a.questions) q),'[]'::jsonb),
 coalesce((SELECT jsonb_agg(jsonb_build_object('id',q->>'questionId','score',q->'score100','points',q->'points100')) FROM jsonb_array_elements(r.payload->'rows') q),'[]'::jsonb)
 FROM cohort a LEFT JOIN exam_attempt_group_snapshots z ON z.center=$1 AND z.attempt_id=a.id
 LEFT JOIN marking_sheets s ON s.center=$1 AND s.attempt_id=a.id
 LEFT JOIN LATERAL (SELECT payload FROM marking_releases r WHERE r.center=s.center AND r.sheet_id=s.id AND coalesce((payload->>'keyVersion')::int,0)=$3 ORDER BY version DESC LIMIT 1) r ON true`, c, id, keyVersion)
	if e != nil {
		return v, e
	}
	defer rows.Close()
	groups := map[string]*ComparisonGroup{}
	for rows.Next() {
		var rawGroups, rawSnapshots, rawScores []byte
		var total, points, pending sql.NullInt64
		if e = rows.Scan(&rawGroups, &total, &points, &pending, &rawSnapshots, &rawScores); e != nil {
			return v, e
		}
		memberships, known := readFrozenGroups(rawGroups)
		if !known {
			v.Unknown++
			continue
		}
		v.Snapshotted++
		if len(memberships) > 1 {
			v.Overlapping++
		}
		var snapshots []psychometricQuestion
		var scores []publishedItemScore
		released := false
		if total.Valid && points.Valid && points.Int64 > 0 && (!pending.Valid || pending.Int64 == 0) && json.Unmarshal(rawSnapshots, &snapshots) == nil && json.Unmarshal(rawScores, &scores) == nil {
			_, released = completeScoreVector(expected, snapshots, scores, total.Int64, points.Int64)
		}
		if len(memberships) == 0 {
			memberships = []frozenGroup{{}}
		}
		for _, m := range memberships {
			gid := comparisonGroupID(m)
			g, ok := groups[gid]
			if !ok {
				if len(groups) >= GroupComparisonDefinitions {
					return v, GroupComparisonLimit
				}
				g = &ComparisonGroup{ID: gid, Title: m.Title, Ungrouped: m.ID == ""}
				groups[gid] = g
			}
			g.Participants++
			if released {
				g.Released++
				percent := float64(total.Int64) * 100 / float64(points.Int64)
				g.moments.add(percent, percent)
			} else {
				g.Pending++
			}
		}
	}
	if e = rows.Err(); e != nil {
		return v, e
	}
	rows.Close()
	all := make([]ComparisonGroup, 0, len(groups))
	for _, g := range groups {
		if g.Released >= AnalysisMinimum {
			mean := g.moments.x
			sd := math.Sqrt(math.Max(0, g.moments.m2x) / float64(g.Released-1))
			g.MeanPercent = &mean
			g.StdDevPercent = &sd
		}
		all = append(all, *g)
	}
	// Name order, never a hidden rank by performance.
	sort.Slice(all, func(i, j int) bool {
		if all[i].Ungrouped != all[j].Ungrouped {
			return !all[i].Ungrouped
		}
		if all[i].Title != all[j].Title {
			return all[i].Title < all[j].Title
		}
		return all[i].ID < all[j].ID
	})
	// Distinct historical group identities can legitimately share a label.
	for i := 0; i < len(all); {
		j := i + 1
		for j < len(all) && all[j].Title == all[i].Title && all[j].Ungrouped == all[i].Ungrouped {
			j++
		}
		if j-i > 1 {
			for n := i; n < j; n++ {
				all[n].Variant = n - i + 1
			}
		}
		i = j
	}
	v.Total = len(all)
	pages := max(1, (v.Total+v.PageSize-1)/v.PageSize)
	if v.Page > pages {
		v.Page = pages
	}
	start := (v.Page - 1) * v.PageSize
	end := min(start+v.PageSize, len(all))
	v.Items = all[start:end]
	return v, tx.Commit()
}
