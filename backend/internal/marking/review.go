package marking

import (
	"arezo/internal/access"
	"arezo/internal/questions/questiontype"
	"context"
	"database/sql"
	"encoding/json"
	"reflect"
	"unicode/utf8"
)

type ReviewSummary struct {
	ID         string `json:"id"`
	QuestionID string `json:"questionId"`
	State      string `json:"state"`
}
type Review struct {
	ID         string `json:"id"`
	SheetID    string `json:"sheetId"`
	Title      string `json:"title"`
	QuestionID string `json:"questionId"`
	State      string `json:"state"`
	Revision   int    `json:"revision"`
	Task       Task   `json:"task"`
	Files      []File `json:"files"`
	Primary    *Mark  `json:"primary"`
	Secondary  *Mark  `json:"secondary"`
	Final      *Mark  `json:"final"`
	CanReview  bool   `json:"canReview"`
	CanResolve bool   `json:"canResolve"`
}
type reviewRow struct {
	summary            ReviewSummary
	sheet              string
	primary, secondary Mark
	reviewer           sql.NullInt64
	independent        bool
}

func openReview(ctx context.Context, tx *sql.Tx, c, id string) (bool, error) {
	var yes bool
	e := tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT FROM marking_reviews WHERE center=$1 AND sheet_id=$2 AND state IN('requested','conflict'))", c, id).Scan(&yes)
	return yes, e
}
func publicationBlocked(ctx context.Context, tx *sql.Tx, c, id string) (bool, error) {
	var yes bool
	e := tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT FROM marking_reviews WHERE center=$1 AND sheet_id=$2 AND state IN('requested','conflict')) OR EXISTS(SELECT FROM marking_appeals WHERE center=$1 AND sheet_id=$2 AND state='open')", c, id).Scan(&yes)
	return yes, e
}
func primaryActor(ctx context.Context, tx *sql.Tx, c, id string, actor int64) (bool, error) {
	var yes bool
	e := tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT FROM marking_events WHERE center=$1 AND sheet_id=$2 AND actor_id=$3 AND action IN('assess','resolve','appeal-revise'))", c, id, actor).Scan(&yes)
	return yes, e
}
func applyManual(ctx context.Context, tx *sql.Tx, c string, r *record, qid string, scores map[string]int, feedback string) error {
	for i, q := range r.questions {
		if q.ID != qid {
			continue
		}
		if !manual(q.Kind) {
			return Invalid
		}
		private, old, e := key(ctx, tx, c, r.attemptID, qid)
		if e != nil {
			return e
		}
		parsed, e := questiontype.Parse(spec(q, private, old))
		if e != nil {
			return e
		}
		v, e := parsed.Assess(scores)
		if e != nil {
			return Invalid
		}
		r.sheet.Marks[i].Score100 = v.Score100
		r.sheet.Marks[i].Criteria = scores
		r.sheet.Marks[i].Feedback = feedback
		return nil
	}
	return Invalid
}
func saveMarks(ctx context.Context, tx *sql.Tx, c string, r *record) error {
	r.sheet.Revision++
	raw, _ := json.Marshal(r.sheet.Marks)
	_, e := tx.ExecContext(ctx, "UPDATE marking_sheets SET revision=$3,marks=$4 WHERE center=$1 AND id=$2", c, r.sheet.ID, r.sheet.Revision, string(raw))
	return e
}
func summaries(ctx context.Context, tx *sql.Tx, c string, out *Sheet) error {
	out.Reviews = []ReviewSummary{}
	rows, e := tx.QueryContext(ctx, "SELECT id,question_id,state FROM marking_reviews WHERE center=$1 AND sheet_id=$2 ORDER BY created_at,id", c, out.ID)
	if e != nil {
		return e
	}
	for rows.Next() {
		var v ReviewSummary
		if e = rows.Scan(&v.ID, &v.QuestionID, &v.State); e != nil {
			rows.Close()
			return e
		}
		out.Reviews = append(out.Reviews, v)
	}
	e = rows.Err()
	rows.Close()
	if e != nil {
		return e
	}
	out.ReviewBlocked, e = openReview(ctx, tx, c, out.ID)
	if e != nil {
		return e
	}
	out.PublicationBlocked, e = publicationBlocked(ctx, tx, c, out.ID)
	return e
}
func (s Store) RequestReview(ctx context.Context, h []byte, c, id, qid string, in Publication) (ReviewSummary, error) {
	var out ReviewSummary
	if !uuid.MatchString(id) || !uuid.MatchString(qid) || !uuid.MatchString(in.RequestID) || in.ExpectedRevision < 1 || !validText(in.Reason, 2000) {
		return out, Invalid
	}
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	a, e := access.Require(ctx, tx, h, c, "answers.grade")
	if e != nil {
		return out, e
	}
	r, e := load(ctx, tx, c, id)
	if e != nil {
		return out, e
	}
	if e = initialize(ctx, tx, c, &r); e != nil {
		return out, e
	}
	hash, _, done, e := replay(ctx, tx, c, id, a.ID, in.RequestID, struct {
		Action, Question string
		Command          Publication
	}{"request-review", qid, in})
	if e != nil {
		return out, e
	}
	if done {
		e = tx.QueryRowContext(ctx, "SELECT id,question_id,state FROM marking_reviews WHERE center=$1 AND sheet_id=$2 AND requester_id=$3 AND request_id=$4", c, id, a.ID, in.RequestID).Scan(&out.ID, &out.QuestionID, &out.State)
		if e != nil {
			return out, e
		}
		return out, tx.Commit()
	}
	if r.sheet.Revision != in.ExpectedRevision {
		return out, Conflict
	}
	blocked, e := openReview(ctx, tx, c, id)
	if e != nil {
		return out, e
	}
	if blocked {
		return out, Pending
	}
	var first *Mark
	for i := range r.sheet.Marks {
		m := &r.sheet.Marks[i]
		if m.QuestionID == qid && m.Manual && m.Score100 != nil {
			first = m
			break
		}
	}
	if first == nil {
		return out, Invalid
	}
	raw, _ := json.Marshal(first)
	e = tx.QueryRowContext(ctx, `INSERT INTO marking_reviews(center,sheet_id,question_id,requester_id,request_id,primary_mark,primary_actors) VALUES($1,$2,$3,$4,$5,$6,ARRAY(SELECT DISTINCT actor_id FROM marking_events WHERE center=$1 AND sheet_id=$2 AND actor_id IS NOT NULL AND action IN('assess','resolve','appeal-revise'))) RETURNING id,question_id,state`, c, id, qid, a.ID, in.RequestID, string(raw)).Scan(&out.ID, &out.QuestionID, &out.State)
	if e != nil {
		return out, e
	}
	if e = saveMarks(ctx, tx, c, &r); e != nil {
		return out, e
	}
	if e = audit(ctx, tx, c, id, a.ID, r.sheet.Revision, "request-review", in.Reason, out); e != nil {
		return out, e
	}
	if e = command(ctx, tx, c, id, a.ID, in.RequestID, hash, 0); e != nil {
		return out, e
	}
	return out, tx.Commit()
}
func loadReview(ctx context.Context, tx *sql.Tx, c, id string, actor int64) (record, reviewRow, error) {
	var row reviewRow
	var r record
	e := tx.QueryRowContext(ctx, "SELECT sheet_id FROM marking_reviews WHERE center=$1 AND id::text=$2", c, id).Scan(&row.sheet)
	if e == sql.ErrNoRows {
		return r, row, Missing
	}
	if e != nil {
		return r, row, e
	}
	r, e = load(ctx, tx, c, row.sheet)
	if e != nil {
		return r, row, e
	}
	var first, second []byte
	e = tx.QueryRowContext(ctx, "SELECT id,question_id,state,primary_mark,secondary_mark,reviewer_id,NOT($3=ANY(primary_actors)) FROM marking_reviews WHERE center=$1 AND id::text=$2", c, id, actor).Scan(&row.summary.ID, &row.summary.QuestionID, &row.summary.State, &first, &second, &row.reviewer, &row.independent)
	if e != nil {
		return r, row, e
	}
	if e = json.Unmarshal(first, &row.primary); e != nil {
		return r, row, e
	}
	if second != nil {
		e = json.Unmarshal(second, &row.secondary)
	}
	return r, row, e
}
func reviewView(ctx context.Context, tx *sql.Tx, c string, r record, row reviewRow, actor int64) (Review, error) {
	out := Review{ID: row.summary.ID, SheetID: r.sheet.ID, Title: r.content.Title, QuestionID: row.summary.QuestionID, State: row.summary.State, Revision: r.sheet.Revision, Files: []File{}, CanReview: row.summary.State == "requested" && row.independent, CanResolve: row.summary.State == "conflict" && row.independent && row.reviewer.Int64 != actor}
	// Only the active question's answer and rubric are exposed. The first mark is
	// deliberately absent until the independent second assessment is submitted.
	sheet, e := decorate(ctx, tx, c, r, true, false)
	if e != nil {
		return out, e
	}
	for _, t := range sheet.Tasks {
		if t.Question.ID == out.QuestionID {
			out.Task = t
		}
	}
	for _, f := range sheet.Files {
		if f.QuestionID == out.QuestionID {
			out.Files = append(out.Files, f)
		}
	}
	if row.summary.State != "requested" {
		out.Primary = &row.primary
		out.Secondary = &row.secondary
	}
	if row.summary.State == "resolved" {
		for i := range r.sheet.Marks {
			if r.sheet.Marks[i].QuestionID == out.QuestionID {
				out.Final = &r.sheet.Marks[i]
			}
		}
	}
	return out, nil
}
func (s Store) Review(ctx context.Context, h []byte, c, id string) (Review, error) {
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return Review{}, e
	}
	defer tx.Rollback()
	a, e := access.Require(ctx, tx, h, c, "answers.review")
	if e != nil {
		return Review{}, e
	}
	r, row, e := loadReview(ctx, tx, c, id, a.ID)
	if e != nil {
		return Review{}, e
	}
	out, e := reviewView(ctx, tx, c, r, row, a.ID)
	if e != nil {
		return out, e
	}
	return out, tx.Commit()
}
func (s Store) ReviewAssess(ctx context.Context, h []byte, c, id string, in Assessment, resolve bool) (Review, error) {
	if !uuid.MatchString(id) || !uuid.MatchString(in.RequestID) || in.ExpectedRevision < 1 || !validText(in.Reason, 2000) || utf8.RuneCountInString(in.Feedback) > 5000 {
		return Review{}, Invalid
	}
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return Review{}, e
	}
	defer tx.Rollback()
	a, e := access.Require(ctx, tx, h, c, "answers.review")
	if e != nil {
		return Review{}, e
	}
	r, row, e := loadReview(ctx, tx, c, id, a.ID)
	if e != nil {
		return Review{}, e
	}
	action := "review"
	if resolve {
		action = "resolve"
	}
	hash, _, done, e := replay(ctx, tx, c, r.sheet.ID, a.ID, in.RequestID, struct {
		Action, Round string
		Command       Assessment
	}{action, id, in})
	if e != nil {
		return Review{}, e
	}
	if !done {
		if r.sheet.Revision != in.ExpectedRevision {
			return Review{}, Conflict
		}
		if !row.independent || (resolve && row.reviewer.Int64 == a.ID) {
			return Review{}, access.Denied
		}
		if (!resolve && row.summary.State != "requested") || (resolve && row.summary.State != "conflict") {
			return Review{}, Conflict
		}
		if e = applyManual(ctx, tx, c, &r, row.summary.QuestionID, in.Scores, in.Feedback); e != nil {
			return Review{}, e
		}
		var proposed Mark
		for _, m := range r.sheet.Marks {
			if m.QuestionID == row.summary.QuestionID {
				proposed = m
			}
		}
		if !resolve {
			raw, _ := json.Marshal(proposed)
			row.summary.State = "conflict"
			if reflect.DeepEqual(proposed.Criteria, row.primary.Criteria) {
				row.summary.State = "confirmed"
			}
			_, e = tx.ExecContext(ctx, "UPDATE marking_reviews SET state=$3,secondary_mark=$4,reviewer_id=$5 WHERE center=$1 AND id=$2", c, id, row.summary.State, string(raw), a.ID)
			row.secondary = proposed
			row.reviewer = sql.NullInt64{Int64: a.ID, Valid: true}
			for i, m := range r.sheet.Marks {
				if m.QuestionID == row.summary.QuestionID {
					r.sheet.Marks[i] = row.primary
				}
			}
		} else {
			row.summary.State = "resolved"
			_, e = tx.ExecContext(ctx, "UPDATE marking_reviews SET state='resolved',resolver_id=$3 WHERE center=$1 AND id=$2", c, id, a.ID)
		}
		if e != nil {
			return Review{}, e
		}
		if e = saveMarks(ctx, tx, c, &r); e != nil {
			return Review{}, e
		}
		if e = audit(ctx, tx, c, r.sheet.ID, a.ID, r.sheet.Revision, action, in.Reason, struct {
			Round, Question string
			Assessment      Assessment
		}{id, row.summary.QuestionID, in}); e != nil {
			return Review{}, e
		}
		if e = command(ctx, tx, c, r.sheet.ID, a.ID, in.RequestID, hash, 0); e != nil {
			return Review{}, e
		}
	}
	if e = automatic(ctx, tx, c, &r); e != nil {
		return Review{}, e
	}
	out, e := reviewView(ctx, tx, c, r, row, a.ID)
	if e != nil {
		return out, e
	}
	return out, tx.Commit()
}
