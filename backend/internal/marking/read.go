package marking

import (
	"arezo/internal/access"
	"arezo/internal/questions"
	"arezo/internal/questions/questiontype"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
)

func (s Store) Queue(ctx context.Context, h []byte, c, exam string, page int) (Queue, error) {
	if page < 1 {
		page = 1
	}
	if page > 100000 {
		page = 100000
	}
	out := Queue{Items: []Summary{}, Page: page, PageSize: 20}
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	if _, _, _, e = authorize(ctx, tx, h, c); e != nil {
		return out, e
	}
	const filter = ` FROM marking_sheets s JOIN exam_attempts a ON a.center=s.center AND a.id=s.attempt_id JOIN exams e ON e.center=a.center AND e.id=a.exam_id WHERE s.center=$1 AND e.deleted_at IS NULL AND ($2='' OR e.id::text=$2)`
	if e = tx.QueryRowContext(ctx, "SELECT count(*)"+filter, c, exam).Scan(&out.Total); e != nil {
		return out, e
	}
	rows, e := tx.QueryContext(ctx, `SELECT s.id,e.id,e.content->>'title',s.initialized,CASE WHEN NOT s.initialized THEN -1 ELSE (SELECT count(*) FROM jsonb_array_elements(s.marks) m WHERE m->'score100'='null'::jsonb) END,(SELECT coalesce(max(version),0) FROM marking_releases r WHERE r.center=s.center AND r.sheet_id=s.id)`+filter+" ORDER BY s.id LIMIT 20 OFFSET $3", c, exam, (page-1)*20)
	if e != nil {
		return out, e
	}
	defer rows.Close()
	for rows.Next() {
		var v Summary
		if e = rows.Scan(&v.ID, &v.ExamID, &v.Title, &v.Initialized, &v.Pending, &v.PublishedVersion); e != nil {
			return out, e
		}
		out.Items = append(out.Items, v)
	}
	return out, rows.Err()
}

type CandidateResult struct {
	Available bool     `json:"available"`
	Report    *Report  `json:"report"`
	Versions  []int    `json:"versions"`
	Appeals   []Appeal `json:"appeals"`
}

func (s Store) Candidate(ctx context.Context, h []byte, c, attempt string, version int) (CandidateResult, error) {
	out := CandidateResult{Versions: []int{}}
	if !uuid.MatchString(attempt) || version < 0 {
		return out, Missing
	}
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	r, _, e := candidateRecord(ctx, tx, h, c, attempt)
	if e != nil {
		return out, e
	}
	id := r.sheet.ID
	if e = initialize(ctx, tx, c, &r); e != nil {
		return out, e
	}
	if e = automatic(ctx, tx, c, &r); e != nil {
		return out, e
	}
	report, e := readRelease(ctx, tx, c, id, version)
	if e != nil && !errors.Is(e, Pending) {
		return out, e
	}
	if e == nil {
		out.Available = true
		out.Report = &report
	}
	rows, e := tx.QueryContext(ctx, "SELECT version FROM marking_releases WHERE center=$1 AND sheet_id=$2 ORDER BY version DESC", c, id)
	if e != nil {
		return out, e
	}
	for rows.Next() {
		var n int
		if e = rows.Scan(&n); e != nil {
			rows.Close()
			return out, e
		}
		out.Versions = append(out.Versions, n)
	}
	e = rows.Err()
	rows.Close()
	if e != nil {
		return out, e
	}
	out.Appeals, e = appeals(ctx, tx, c, id)
	if e != nil {
		return out, e
	}
	return out, tx.Commit()
}
func attached(r record, id string) bool {
	for _, q := range r.questions {
		if !manual(q.Kind) {
			continue
		}
		var a questiontype.WrittenAnswer
		if json.Unmarshal(r.answers[q.ID], &a) != nil {
			continue
		}
		for _, f := range a.FileIDs {
			if f == id {
				return true
			}
		}
	}
	return false
}
func (s Store) File(ctx context.Context, h []byte, c, id, fid string) (string, []byte, error) {
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return "", nil, e
	}
	defer tx.Rollback()
	if _, e = access.Require(ctx, tx, h, c, "answers.grade"); e != nil {
		return "", nil, e
	}
	r, e := load(ctx, tx, c, id)
	if e != nil {
		return "", nil, e
	}
	if !attached(r, fid) {
		return "", nil, Missing
	}
	var typ string
	var data []byte
	e = tx.QueryRowContext(ctx, "SELECT mime,data FROM exam_attempt_files WHERE center=$1 AND attempt_id=$2 AND id::text=$3", c, r.attemptID, fid).Scan(&typ, &data)
	if e == sql.ErrNoRows {
		return "", nil, Missing
	}
	return typ, data, e
}
func (s Store) Image(ctx context.Context, h []byte, c, id, image string) (string, []byte, error) {
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return "", nil, e
	}
	defer tx.Rollback()
	if _, e = access.Require(ctx, tx, h, c, "answers.grade"); e != nil {
		return "", nil, e
	}
	r, e := load(ctx, tx, c, id)
	if e != nil {
		return "", nil, e
	}
	for _, q := range r.questions {
		if !manual(q.Kind) {
			continue
		}
		if q.ImageID == image || (q.Reference != nil && q.Reference.ImageID == image) {
			typ, data, e := (questions.Postgres{DB: s.DB}).LoadReference(ctx, c, image, q.ID, q.Version)
			if errors.Is(e, questions.Missing) {
				e = Missing
			}
			return typ, data, e
		}
	}
	return "", nil, Missing
}

// Tick computes submitted sheets and makes the first automatic release only.
// Subsequent corrections stay private until an authorized explicit release.
func (s Store) Tick(ctx context.Context) error {
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return e
	}
	defer tx.Rollback()
	rows, e := tx.QueryContext(ctx, `SELECT s.center,s.id FROM marking_sheets s JOIN exam_attempts a ON a.center=s.center AND a.id=s.attempt_id JOIN exams e ON e.center=a.center AND e.id=a.exam_id WHERE e.deleted_at IS NULL AND (NOT s.initialized OR (NOT s.publication_hold AND NOT EXISTS(SELECT FROM marking_reviews z WHERE z.center=s.center AND z.sheet_id=s.id AND z.state IN('requested','conflict')) AND NOT EXISTS(SELECT FROM marking_appeals z WHERE z.center=s.center AND z.sheet_id=s.id AND z.state='open') AND NOT EXISTS(SELECT FROM marking_releases r WHERE r.center=s.center AND r.sheet_id=s.id) AND NOT EXISTS(SELECT FROM jsonb_array_elements(s.marks) m WHERE m->'score100'='null'::jsonb) AND CASE e.content->'rules'->>'resultMode' WHEN 'scheduled' THEN (e.content->'rules'->>'resultLocal')::timestamp AT TIME ZONE e.timezone <= clock_timestamp() WHEN 'after_due' THEN greatest(e.closes_at,(SELECT max((x->>'closesLocal')::timestamp AT TIME ZONE e.timezone) FROM jsonb_array_elements(coalesce(nullif(e.content->'rules'->'exceptions','null'::jsonb),'[]'::jsonb)) x))<=clock_timestamp() ELSE false END)) ORDER BY s.initialized,s.id LIMIT 25 FOR SHARE OF e SKIP LOCKED`)
	if e != nil {
		return e
	}
	type item struct{ c, id string }
	items := []item{}
	for rows.Next() {
		var v item
		if e = rows.Scan(&v.c, &v.id); e != nil {
			rows.Close()
			return e
		}
		items = append(items, v)
	}
	e = rows.Err()
	rows.Close()
	if e != nil {
		return e
	}
	for _, v := range items {
		r, e := load(ctx, tx, v.c, v.id)
		if e != nil {
			return e
		}
		if e = initialize(ctx, tx, v.c, &r); e != nil {
			return e
		}
		if e = automatic(ctx, tx, v.c, &r); e != nil {
			return e
		}
	}
	return tx.Commit()
}
