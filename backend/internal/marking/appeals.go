package marking

import (
	"arezo/internal/access"
	"arezo/internal/questions/questiontype"
	"context"
	"database/sql"
	"time"
	"unicode/utf8"
)

type Appeal struct {
	ID         string     `json:"id"`
	QuestionID string     `json:"questionId"`
	Version    int        `json:"version"`
	Text       string     `json:"text"`
	State      string     `json:"state"`
	Revision   int        `json:"revision"`
	Reply      string     `json:"reply"`
	Decision   string     `json:"decision"`
	CreatedAt  time.Time  `json:"createdAt"`
	DecidedAt  *time.Time `json:"decidedAt"`
}
type AppealCommand struct {
	RequestID  string `json:"requestId"`
	Version    int    `json:"version"`
	QuestionID string `json:"questionId"`
	Text       string `json:"text"`
}
type AppealDecision struct {
	RequestID             string         `json:"requestId"`
	ExpectedRevision      int            `json:"expectedRevision"`
	ExpectedSheetRevision int            `json:"expectedSheetRevision"`
	Decision              string         `json:"decision"`
	Scores                map[string]int `json:"scores"`
	Feedback              string         `json:"feedback"`
	Reply                 string         `json:"reply"`
	Reason                string         `json:"reason"`
}
type AppealDetail struct {
	Appeal        Appeal    `json:"appeal"`
	SheetID       string    `json:"sheetId"`
	Title         string    `json:"title"`
	SheetRevision int       `json:"sheetRevision"`
	CanDecide     bool      `json:"canDecide"`
	Task          *Task     `json:"task"`
	Files         []File    `json:"files"`
	Mark          Mark      `json:"mark"`
	Published     ResultRow `json:"published"`
}

func candidateRecord(ctx context.Context, tx *sql.Tx, h []byte, c, attempt string) (record, int64, error) {
	var r record
	var account int64
	e := tx.QueryRowContext(ctx, `SELECT m.account_id FROM sessions s JOIN memberships m USING(account_id,center) JOIN roles r ON r.code=m.role WHERE s.token_hash=$1 AND s.center=$2 AND s.expires_at>clock_timestamp() AND m.active AND m.deleted_at IS NULL AND m.role='student' AND r.deleted_at IS NULL FOR SHARE OF m`, h, c).Scan(&account)
	if e == sql.ErrNoRows {
		return r, 0, access.Denied
	}
	if e != nil {
		return r, 0, e
	}
	var id string
	e = tx.QueryRowContext(ctx, `SELECT s.id FROM marking_sheets s JOIN exam_attempts a ON a.center=s.center AND a.id=s.attempt_id JOIN exams e ON e.center=a.center AND e.id=a.exam_id WHERE a.center=$1 AND a.id::text=$2 AND a.account_id=$3 AND a.submitted_at IS NOT NULL AND e.deleted_at IS NULL AND EXISTS(SELECT FROM exam_audience_members(e.center,e.content) m WHERE m.account_id=a.account_id)`, c, attempt, account).Scan(&id)
	if e == sql.ErrNoRows {
		return r, 0, Missing
	}
	if e != nil {
		return r, 0, e
	}
	r, e = load(ctx, tx, c, id)
	return r, account, e
}

const appealFields = "id,question_id,version,text,state,revision,reply,decision,created_at,decided_at"

func scanAppeal(row interface{ Scan(...any) error }) (Appeal, error) {
	var a Appeal
	var at sql.NullTime
	e := row.Scan(&a.ID, &a.QuestionID, &a.Version, &a.Text, &a.State, &a.Revision, &a.Reply, &a.Decision, &a.CreatedAt, &at)
	if at.Valid {
		a.DecidedAt = &at.Time
	}
	if e == sql.ErrNoRows {
		e = Missing
	}
	return a, e
}
func appeals(ctx context.Context, tx *sql.Tx, c, id string) ([]Appeal, error) {
	out := []Appeal{}
	rows, e := tx.QueryContext(ctx, "SELECT "+appealFields+" FROM marking_appeals WHERE center=$1 AND sheet_id=$2 ORDER BY created_at,id", c, id)
	if e != nil {
		return out, e
	}
	defer rows.Close()
	for rows.Next() {
		a, e := scanAppeal(rows)
		if e != nil {
			return out, e
		}
		out = append(out, a)
	}
	return out, rows.Err()
}
func (s Store) Appeal(ctx context.Context, h []byte, c, attempt string, in AppealCommand) (Appeal, error) {
	if !uuid.MatchString(attempt) || !uuid.MatchString(in.RequestID) || !uuid.MatchString(in.QuestionID) || in.Version < 1 || !validText(in.Text, 5000) {
		return Appeal{}, Invalid
	}
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return Appeal{}, e
	}
	defer tx.Rollback()
	r, actor, e := candidateRecord(ctx, tx, h, c, attempt)
	if e != nil {
		return Appeal{}, e
	}
	hash, _, done, e := replay(ctx, tx, c, r.sheet.ID, actor, in.RequestID, struct {
		Action  string
		Command AppealCommand
	}{"appeal", in})
	if e != nil {
		return Appeal{}, e
	}
	if done {
		out, e := scanAppeal(tx.QueryRowContext(ctx, "SELECT "+appealFields+" FROM marking_appeals WHERE center=$1 AND sheet_id=$2 AND creator_id=$3 AND request_id=$4", c, r.sheet.ID, actor, in.RequestID))
		if e != nil {
			return out, e
		}
		return out, tx.Commit()
	}
	latest, e := readRelease(ctx, tx, c, r.sheet.ID, 0)
	if e != nil {
		return Appeal{}, e
	}
	if latest.Version != in.Version {
		return Appeal{}, Conflict
	}
	found := false
	for _, row := range latest.Rows {
		if row.QuestionID == in.QuestionID {
			found = true
		}
	}
	if !found {
		return Appeal{}, Invalid
	}
	var exists bool
	if e = tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT FROM marking_appeals WHERE center=$1 AND sheet_id=$2 AND version=$3 AND question_id=$4)", c, r.sheet.ID, in.Version, in.QuestionID).Scan(&exists); e != nil {
		return Appeal{}, e
	}
	if exists {
		return Appeal{}, Conflict
	}
	out, e := scanAppeal(tx.QueryRowContext(ctx, "INSERT INTO marking_appeals(center,sheet_id,question_id,version,request_id,creator_id,text) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING "+appealFields, c, r.sheet.ID, in.QuestionID, in.Version, in.RequestID, actor, in.Text))
	if e != nil {
		return out, e
	}
	if e = saveMarks(ctx, tx, c, &r); e != nil {
		return out, e
	}
	if e = audit(ctx, tx, c, r.sheet.ID, actor, r.sheet.Revision, "appeal", "ثبت اعتراض به نسخهٔ منتشرشده", out); e != nil {
		return out, e
	}
	if e = command(ctx, tx, c, r.sheet.ID, actor, in.RequestID, hash, 0); e != nil {
		return out, e
	}
	return out, tx.Commit()
}
func loadAppeal(ctx context.Context, tx *sql.Tx, c, id string) (record, Appeal, error) {
	var sheet string
	e := tx.QueryRowContext(ctx, "SELECT sheet_id FROM marking_appeals WHERE center=$1 AND id::text=$2", c, id).Scan(&sheet)
	if e == sql.ErrNoRows {
		return record{}, Appeal{}, Missing
	}
	if e != nil {
		return record{}, Appeal{}, e
	}
	r, e := load(ctx, tx, c, sheet)
	if e != nil {
		return r, Appeal{}, e
	}
	a, e := scanAppeal(tx.QueryRowContext(ctx, "SELECT "+appealFields+" FROM marking_appeals WHERE center=$1 AND id::text=$2", c, id))
	return r, a, e
}
func appealView(ctx context.Context, tx *sql.Tx, c string, r record, a Appeal, actor int64) (AppealDetail, error) {
	out := AppealDetail{Appeal: a, SheetID: r.sheet.ID, Title: r.content.Title, SheetRevision: r.sheet.Revision, Files: []File{}}
	published, e := readRelease(ctx, tx, c, r.sheet.ID, a.Version)
	if e != nil {
		return out, e
	}
	for _, row := range published.Rows {
		if row.QuestionID == a.QuestionID {
			out.Published = row
		}
	}
	was, e := primaryActor(ctx, tx, c, r.sheet.ID, actor)
	if e != nil {
		return out, e
	}
	out.CanDecide = a.State == "open" && !was
	sheet, e := decorate(ctx, tx, c, r, true, false)
	if e != nil {
		return out, e
	}
	for i := range sheet.Tasks {
		if sheet.Tasks[i].Question.ID == a.QuestionID {
			out.Task = &sheet.Tasks[i]
		}
	}
	if out.Task == nil {
		for _, q := range r.questions {
			if q.ID == a.QuestionID {
				answer := r.answers[q.ID]
				if len(answer) == 0 {
					answer = blank(q.Kind)
				}
				out.Task = &Task{Question: q, Answer: answer, Rubric: questiontype.WrittenKey{Criteria: []questiontype.Criterion{}}}
			}
		}
	}
	for _, f := range sheet.Files {
		if f.QuestionID == a.QuestionID {
			out.Files = append(out.Files, f)
		}
	}
	for _, m := range r.sheet.Marks {
		if m.QuestionID == a.QuestionID {
			out.Mark = m
		}
	}
	return out, nil
}
func (s Store) AppealDetail(ctx context.Context, h []byte, c, id string) (AppealDetail, error) {
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return AppealDetail{}, e
	}
	defer tx.Rollback()
	actor, e := access.Require(ctx, tx, h, c, "answers.review")
	if e != nil {
		return AppealDetail{}, e
	}
	r, a, e := loadAppeal(ctx, tx, c, id)
	if e != nil {
		return AppealDetail{}, e
	}
	out, e := appealView(ctx, tx, c, r, a, actor.ID)
	if e != nil {
		return out, e
	}
	return out, tx.Commit()
}
func (s Store) DecideAppeal(ctx context.Context, h []byte, c, id string, in AppealDecision) (AppealDetail, error) {
	if !uuid.MatchString(id) || !uuid.MatchString(in.RequestID) || in.ExpectedRevision < 1 || in.ExpectedSheetRevision < 1 || (in.Decision != "keep" && in.Decision != "revise") || !validText(in.Reply, 5000) || !validText(in.Reason, 2000) || utf8.RuneCountInString(in.Feedback) > 5000 {
		return AppealDetail{}, Invalid
	}
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return AppealDetail{}, e
	}
	defer tx.Rollback()
	actor, e := access.Require(ctx, tx, h, c, "answers.review")
	if e != nil {
		return AppealDetail{}, e
	}
	r, a, e := loadAppeal(ctx, tx, c, id)
	if e != nil {
		return AppealDetail{}, e
	}
	hash, _, done, e := replay(ctx, tx, c, r.sheet.ID, actor.ID, in.RequestID, struct {
		Action, Appeal string
		Command        AppealDecision
	}{"decide-appeal", id, in})
	if e != nil {
		return AppealDetail{}, e
	}
	if !done {
		if r.sheet.Revision != in.ExpectedSheetRevision || a.Revision != in.ExpectedRevision || a.State != "open" {
			return AppealDetail{}, Conflict
		}
		was, e := primaryActor(ctx, tx, c, r.sheet.ID, actor.ID)
		if e != nil {
			return AppealDetail{}, e
		}
		if was {
			return AppealDetail{}, access.Denied
		}
		if in.Decision == "revise" {
			blocked, e := openReview(ctx, tx, c, r.sheet.ID)
			if e != nil {
				return AppealDetail{}, e
			}
			if blocked {
				return AppealDetail{}, Pending
			}
			if e = applyManual(ctx, tx, c, &r, a.QuestionID, in.Scores, in.Feedback); e != nil {
				return AppealDetail{}, e
			}
		} else if len(in.Scores) > 0 || in.Feedback != "" {
			return AppealDetail{}, Invalid
		}
		a, e = scanAppeal(tx.QueryRowContext(ctx, "UPDATE marking_appeals SET state='closed',revision=revision+1,reply=$3,decision=$4,decider_id=$5,decided_at=clock_timestamp() WHERE center=$1 AND id=$2 RETURNING "+appealFields, c, id, in.Reply, in.Decision, actor.ID))
		if e != nil {
			return AppealDetail{}, e
		}
		if e = saveMarks(ctx, tx, c, &r); e != nil {
			return AppealDetail{}, e
		}
		action := "appeal-keep"
		if in.Decision == "revise" {
			action = "appeal-revise"
		}
		if e = audit(ctx, tx, c, r.sheet.ID, actor.ID, r.sheet.Revision, action, in.Reason, struct {
			Appeal   string
			Decision AppealDecision
		}{id, in}); e != nil {
			return AppealDetail{}, e
		}
		if e = command(ctx, tx, c, r.sheet.ID, actor.ID, in.RequestID, hash, 0); e != nil {
			return AppealDetail{}, e
		}
	}
	out, e := appealView(ctx, tx, c, r, a, actor.ID)
	if e != nil {
		return out, e
	}
	return out, tx.Commit()
}
