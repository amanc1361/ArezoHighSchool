package marking

import (
	"arezo/internal/access"
	"arezo/internal/exams"
	"arezo/internal/questions"
	"context"
	"database/sql"
	"errors"
)

type ReviewItem struct {
	ID     string `json:"id"`
	Kind   string `json:"kind"`
	Title  string `json:"title"`
	Prompt string `json:"prompt"`
	State  string `json:"state"`
}
type ReviewQueue struct {
	Items    []ReviewItem `json:"items"`
	Total    int          `json:"total"`
	Page     int          `json:"page"`
	PageSize int          `json:"pageSize"`
}

func (s Store) ReviewQueue(ctx context.Context, h []byte, c string, page int) (ReviewQueue, error) {
	if page < 1 {
		page = 1
	}
	if page > 100000 {
		page = 100000
	}
	out := ReviewQueue{Items: []ReviewItem{}, Page: page, PageSize: 20}
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	if _, e = access.Require(ctx, tx, h, c, "answers.review"); e != nil {
		return out, e
	}
	const source = ` FROM (SELECT id,sheet_id,question_id,state,'review'::text kind FROM marking_reviews WHERE center=$1 UNION ALL SELECT id,sheet_id,question_id,state,'appeal'::text kind FROM marking_appeals WHERE center=$1) x JOIN marking_sheets s ON s.center=$1 AND s.id=x.sheet_id JOIN exam_attempts a ON a.center=s.center AND a.id=s.attempt_id JOIN exams e ON e.center=a.center AND e.id=a.exam_id JOIN exam_questions q ON q.center=e.center AND q.exam_id=e.id AND q.question_id=x.question_id WHERE e.deleted_at IS NULL`
	if e = tx.QueryRowContext(ctx, "SELECT count(*)"+source, c).Scan(&out.Total); e != nil {
		return out, e
	}
	rows, e := tx.QueryContext(ctx, "SELECT x.id,x.kind,e.content->>'title',q.content->>'prompt',x.state"+source+" ORDER BY CASE WHEN x.state IN('requested','conflict','open') THEN 0 ELSE 1 END,x.id LIMIT 20 OFFSET $2", c, (page-1)*20)
	if e != nil {
		return out, e
	}
	defer rows.Close()
	for rows.Next() {
		var v ReviewItem
		if e = rows.Scan(&v.ID, &v.Kind, &v.Title, &v.Prompt, &v.State); e != nil {
			return out, e
		}
		out.Items = append(out.Items, v)
	}
	return out, rows.Err()
}
func (s Store) ReviewResource(ctx context.Context, h []byte, c, kind, id, resource string, image bool) (string, []byte, error) {
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return "", nil, e
	}
	defer tx.Rollback()
	actor, e := access.Require(ctx, tx, h, c, "answers.review")
	if e != nil {
		return "", nil, e
	}
	var r record
	var qid string
	if kind == "review" {
		var row reviewRow
		r, row, e = loadReview(ctx, tx, c, id, actor.ID)
		qid = row.summary.QuestionID
	} else if kind == "appeal" {
		var a Appeal
		r, a, e = loadAppeal(ctx, tx, c, id)
		qid = a.QuestionID
	} else {
		return "", nil, Missing
	}
	if e != nil {
		return "", nil, e
	}
	for _, q := range r.questions {
		if q.ID != qid {
			continue
		}
		if image {
			if q.ImageID != resource && (q.Reference == nil || q.Reference.ImageID != resource) {
				return "", nil, Missing
			}
			typ, data, err := (questions.Postgres{DB: s.DB}).LoadReference(ctx, c, resource, q.ID, q.Version)
			if errors.Is(err, questions.Missing) {
				err = Missing
			}
			return typ, data, err
		}
		// Only files attached to this exact question are available to its reviewer.
		one := r
		one.questions = []exams.Question{q}
		if !attached(one, resource) {
			return "", nil, Missing
		}
		var typ string
		var data []byte
		e = tx.QueryRowContext(ctx, "SELECT mime,data FROM exam_attempt_files WHERE center=$1 AND attempt_id=$2 AND question_id=$3 AND id::text=$4", c, r.attemptID, qid, resource).Scan(&typ, &data)
		if e == sql.ErrNoRows {
			e = Missing
		}
		return typ, data, e
	}
	return "", nil, Missing
}
