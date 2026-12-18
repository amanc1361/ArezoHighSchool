package attempts

import (
	"arezo/internal/access"
	"arezo/internal/exams"
	"arezo/internal/questions/questiontype"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"time"
)

type Store struct{ DB *sql.DB }
type exam struct {
	content exams.Content
	zone    *time.Location
}

func actor(ctx context.Context, tx *sql.Tx, h []byte, center string) (access.Actor, error) {
	var a access.Actor
	e := tx.QueryRowContext(ctx, `SELECT a.id,a.username FROM sessions s JOIN memberships m USING(account_id,center) JOIN accounts a ON a.id=m.account_id JOIN roles r ON r.code=m.role WHERE s.token_hash=$1 AND s.center=$2 AND s.expires_at>clock_timestamp() AND m.active AND m.deleted_at IS NULL AND m.role='student' AND r.deleted_at IS NULL FOR SHARE OF m`, h, center).Scan(&a.ID, &a.Username)
	if errors.Is(e, sql.ErrNoRows) {
		e = access.Denied
	}
	return a, e
}
func loadExam(ctx context.Context, tx *sql.Tx, c, id string, a access.Actor) (exam, error) {
	var x exam
	var raw []byte
	var zone string
	e := tx.QueryRowContext(ctx, `SELECT content,timezone FROM exams e WHERE center=$1 AND id::text=$2 AND deleted_at IS NULL AND published_at IS NOT NULL AND EXISTS(SELECT FROM exam_audience_members(e.center,e.content) m WHERE m.account_id=$3) FOR SHARE OF e`, c, id, a.ID).Scan(&raw, &zone)
	if e == sql.ErrNoRows {
		return x, Missing
	}
	if e != nil {
		return x, e
	}
	if e = json.Unmarshal(raw, &x.content); e != nil {
		return x, e
	}
	x.zone, e = time.LoadLocation(zone)
	return x, e
}
func clock(ctx context.Context, tx *sql.Tx) (time.Time, error) {
	var now time.Time
	e := tx.QueryRowContext(ctx, "SELECT clock_timestamp()").Scan(&now)
	return now, e
}
func limits(x exam, user string) (string, string, int, int) {
	p := x.content
	opens, closes, minutes, max := p.OpensLocal, p.ClosesLocal, p.Minutes, 1
	if p.Rules != nil {
		max = p.Rules.Attempts
		for _, e := range p.Rules.Exceptions {
			if e.Username == user {
				opens, closes, minutes, max = e.OpensLocal, e.ClosesLocal, e.Minutes, e.Attempts
				break
			}
		}
	}
	return opens, closes, minutes, max
}
func (s Store) Lobby(ctx context.Context, h []byte, c, id string) (Lobby, error) {
	out := Lobby{Attempts: []Summary{}}
	if !uuid.MatchString(id) {
		return out, Missing
	}
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	a, e := actor(ctx, tx, h, c)
	if e != nil {
		return out, e
	}
	x, e := loadExam(ctx, tx, c, id, a)
	if e != nil {
		return out, e
	}
	opens, closes, minutes, max := limits(x, a.Username)
	out.ExamID = id
	out.ResultSelection = exams.EffectiveResultSelection(x.content)
	out.Title = x.content.Title
	out.Instructions = x.content.Instructions
	out.Minutes = minutes
	out.MaxAttempts = max
	out.OpensAt, _ = time.ParseInLocation("2006-01-02T15:04", opens, x.zone)
	out.ClosesAt, _ = time.ParseInLocation("2006-01-02T15:04", closes, x.zone)
	rows, e := tx.QueryContext(ctx, "SELECT id,number,submitted_at IS NOT NULL OR due_at<=clock_timestamp() FROM exam_attempts WHERE center=$1 AND exam_id=$2 AND account_id=$3 ORDER BY number", c, id, a.ID)
	if e != nil {
		return out, e
	}
	for rows.Next() {
		var v Summary
		if e = rows.Scan(&v.ID, &v.Number, &v.Submitted); e != nil {
			rows.Close()
			return out, e
		}
		out.Attempts = append(out.Attempts, v)
	}
	e = rows.Err()
	rows.Close()
	if e != nil {
		return out, e
	}
	out.ServerNow, e = clock(ctx, tx)
	out.CanStart = e == nil && !out.ServerNow.Before(out.OpensAt) && out.ServerNow.Before(out.ClosesAt) && len(out.Attempts) < max
	for _, attempt := range out.Attempts {
		if !attempt.Submitted {
			out.CanStart = false
		}
	}
	return out, e
}
func snapshots(ctx context.Context, tx *sql.Tx, c, id string) ([]exams.Question, error) {
	rows, e := tx.QueryContext(ctx, "SELECT question_id,question_version,content FROM exam_questions WHERE center=$1 AND exam_id=$2 ORDER BY position", c, id)
	if e != nil {
		return nil, e
	}
	defer rows.Close()
	out := []exams.Question{}
	for rows.Next() {
		var q exams.Question
		var raw []byte
		if e = rows.Scan(&q.ID, &q.Version, &raw); e != nil {
			return nil, e
		}
		if e = json.Unmarshal(raw, &q); e != nil {
			return nil, e
		}
		// Stable IDs allow option shuffling without changing the historical numeric key.
		if q.Kind == "" {
			q.Kind = questiontype.SingleChoice
			q.FormatVersion = 1
			b := questiontype.ChoiceBody{FixedOrder: q.FixedOptions}
			for i, t := range q.Choices {
				b.Options = append(b.Options, questiontype.Option{ID: fmt.Sprint("legacy-", i), Text: t})
			}
			q.Body, _ = json.Marshal(b)
		}
		out = append(out, q)
	}
	return out, rows.Err()
}
func (s Store) Start(ctx context.Context, h []byte, c, id, request string) (View, error) {
	if !uuid.MatchString(id) || !uuid.MatchString(request) {
		return View{}, Invalid
	}
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return View{}, e
	}
	defer tx.Rollback()
	a, e := actor(ctx, tx, h, c)
	if e != nil {
		return View{}, e
	}
	x, e := loadExam(ctx, tx, c, id, a)
	if e != nil {
		return View{}, e
	}
	if _, e = tx.ExecContext(ctx, "SELECT pg_advisory_xact_lock(hashtextextended($1,0))", c+":"+id+":"+fmt.Sprint(a.ID)); e != nil {
		return View{}, e
	}
	// Start retries must never consume another attempt, even after submission.
	var existing string
	var replay bool
	e = tx.QueryRowContext(ctx, "SELECT id,start_request=$4 FROM exam_attempts WHERE center=$1 AND exam_id=$2 AND account_id=$3 AND (start_request=$4 OR submitted_at IS NULL) ORDER BY (start_request=$4) DESC LIMIT 1", c, id, a.ID, request).Scan(&existing, &replay)
	if e == nil {
		v, e := presentedView(ctx, tx, c, existing, a, x)
		if e != nil {
			return v, e
		}
		if replay || v.Receipt == nil {
			return v, tx.Commit()
		}
	} else if e != sql.ErrNoRows {
		return View{}, e
	}
	var count int
	if e = tx.QueryRowContext(ctx, "SELECT count(*) FROM exam_attempts WHERE center=$1 AND exam_id=$2 AND account_id=$3", c, id, a.ID).Scan(&count); e != nil {
		return View{}, e
	}
	now, e := clock(ctx, tx)
	if e != nil {
		return View{}, e
	}
	due, e := exams.Window(x.content, a.Username, x.zone, time.Time{}, count, now)
	if e != nil {
		// Keep any receipt just created for the expired previous attempt, even
		// when its owner has no remaining quota for a new one.
		if err := tx.Commit(); err != nil {
			return View{}, err
		}
		return View{}, Closed
	}
	qs, e := snapshots(ctx, tx, c, id)
	if e != nil {
		return View{}, e
	}
	qs, e = exams.Presentation(x.content, qs, request)
	if e != nil {
		return View{}, e
	}
	raw, _ := json.Marshal(qs)
	var attemptID string
	e = tx.QueryRowContext(ctx, "INSERT INTO exam_attempts(center,exam_id,account_id,number,start_request,started_at,due_at,questions) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id", c, id, a.ID, count+1, request, now, due, string(raw)).Scan(&attemptID)
	if e != nil {
		return View{}, e
	}
	// One MVCC statement captures a coherent membership/label set. Existing
	// attempts and retries never infer missing historical membership.
	if _, e = tx.ExecContext(ctx, `INSERT INTO exam_attempt_group_snapshots(center,attempt_id,groups)
      SELECT $1,$2,coalesce(jsonb_agg(jsonb_build_object('id',g.id,'title',g.title) ORDER BY g.id),'[]'::jsonb)
      FROM candidate_group_members gm JOIN candidate_groups g ON g.center=gm.center AND g.id=gm.group_id
      WHERE gm.center=$1 AND gm.account_id=$3 AND g.deleted_at IS NULL`, c, attemptID, a.ID); e != nil {
		return View{}, e
	}
	v, e := presentedView(ctx, tx, c, attemptID, a, x)
	if e != nil {
		return v, e
	}
	return v, tx.Commit()
}
func seal(ctx context.Context, tx *sql.Tx, c string, v *View, at time.Time, reason string) error {
	raw, _ := json.Marshal(struct {
		ID        string
		Questions []exams.Question
		Answers   map[string]json.RawMessage
	}{v.ID, v.Questions, v.Answers})
	sum := sha256.Sum256(raw)
	r := Receipt{SubmittedAt: at, Reason: reason, Digest: hex.EncodeToString(sum[:])}
	e := tx.QueryRowContext(ctx, "UPDATE exam_attempts SET submitted_at=$3,receipt=gen_random_uuid(),reason=$4,digest=$5,revision=revision+1 WHERE center=$1 AND id=$2 AND submitted_at IS NULL RETURNING receipt,revision", c, v.ID, at, reason, r.Digest).Scan(&r.ID, &v.Revision)
	if e == nil {
		v.Receipt = &r
		e = attachSources(ctx, tx, c, v)
	}
	return e
}
func loadView(ctx context.Context, tx *sql.Tx, c, id string, a access.Actor, x exam) (View, error) {
	v := View{Title: x.content.Title, Instructions: x.content.Instructions, Sections: x.content.Sections, Files: []File{}, Backtracking: x.content.Rules == nil || x.content.Rules.Backtracking}
	var qs, answers []byte
	var submitted sql.NullTime
	var receipt, reason, digest sql.NullString
	e := tx.QueryRowContext(ctx, `SELECT id,exam_id,number,revision,position,started_at,due_at,questions,answers,submitted_at,receipt,reason,digest FROM exam_attempts WHERE center=$1 AND id::text=$2 AND account_id=$3 FOR UPDATE`, c, id, a.ID).Scan(&v.ID, &v.ExamID, &v.Number, &v.Revision, &v.Position, &v.StartedAt, &v.DueAt, &qs, &answers, &submitted, &receipt, &reason, &digest)
	if e == sql.ErrNoRows {
		return v, Missing
	}
	if e != nil {
		return v, e
	}
	if e = json.Unmarshal(qs, &v.Questions); e != nil {
		return v, e
	}
	if e = json.Unmarshal(answers, &v.Answers); e != nil {
		return v, e
	}
	v.ServerNow, e = clock(ctx, tx)
	if e != nil {
		return v, e
	}
	if submitted.Valid {
		v.Receipt = &Receipt{ID: receipt.String, SubmittedAt: submitted.Time, Reason: reason.String, Digest: digest.String}
	} else if !v.ServerNow.Before(v.DueAt) {
		if e = seal(ctx, tx, c, &v, v.DueAt, "timeout"); e != nil {
			return v, e
		}
	}
	rows, e := tx.QueryContext(ctx, "SELECT id,question_id,name,mime,octet_length(data) FROM exam_attempt_files WHERE center=$1 AND attempt_id=$2 ORDER BY id", c, id)
	if e != nil {
		return v, e
	}
	defer rows.Close()
	for rows.Next() {
		var f File
		if e = rows.Scan(&f.ID, &f.QuestionID, &f.Name, &f.Mime, &f.Size); e != nil {
			return v, e
		}
		v.Files = append(v.Files, f)
	}
	if e = rows.Err(); e != nil {
		return v, e
	}
	if e = rows.Close(); e != nil {
		return v, e
	}
	if e = attachSources(ctx, tx, c, &v); e != nil {
		return v, e
	}
	return v, nil
}

// Internal reads (uploads, downloads and submission) do not serve a new active
// question and must not infer presentation data for historical attempts.
func presentedView(ctx context.Context, tx *sql.Tx, c, id string, a access.Actor, x exam) (View, error) {
	v, err := loadView(ctx, tx, c, id, a, x)
	if err != nil {
		return v, err
	}
	return v, recordPresentation(ctx, tx, c, v)
}

// Record only the active question served by a successful transaction. Merely
// existing in an attempt snapshot does not constitute a presentation.
func recordPresentation(ctx context.Context, tx *sql.Tx, c string, v View) error {
	if v.Receipt != nil || v.Position < 0 || v.Position >= len(v.Questions) {
		return nil
	}
	q := v.Questions[v.Position]
	_, err := tx.ExecContext(ctx, `INSERT INTO exam_question_presentations(center,attempt_id,question_id,question_version)
        VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING`, c, v.ID, q.ID, q.Version)
	return err
}
func beginAttempt(ctx context.Context, db *sql.DB, h []byte, c, id string) (*sql.Tx, access.Actor, exam, error) {
	var a access.Actor
	var x exam
	if !uuid.MatchString(id) {
		return nil, a, x, Missing
	}
	tx, e := db.BeginTx(ctx, nil)
	if e != nil {
		return nil, a, x, e
	}
	fail := func(err error) (*sql.Tx, access.Actor, exam, error) { tx.Rollback(); return nil, a, x, err }
	a, e = actor(ctx, tx, h, c)
	if e != nil {
		return fail(e)
	}
	var examID string
	e = tx.QueryRowContext(ctx, "SELECT exam_id FROM exam_attempts WHERE center=$1 AND id::text=$2 AND account_id=$3", c, id, a.ID).Scan(&examID)
	if e == sql.ErrNoRows {
		return fail(Missing)
	}
	if e != nil {
		return fail(e)
	}
	x, e = loadExam(ctx, tx, c, examID, a)
	if e != nil {
		return fail(e)
	}
	return tx, a, x, nil
}
func (s Store) Read(ctx context.Context, h []byte, c, id string) (View, error) {
	tx, a, x, e := beginAttempt(ctx, s.DB, h, c, id)
	if e != nil {
		return View{}, e
	}
	defer tx.Rollback()
	v, e := presentedView(ctx, tx, c, id, a, x)
	if e != nil {
		return v, e
	}
	return v, tx.Commit()
}
func (s Store) Save(ctx context.Context, h []byte, c, id string, cmd Command) (View, error) {
	if !uuid.MatchString(cmd.RequestID) || cmd.ExpectedRevision < 1 {
		return View{}, Invalid
	}
	tx, a, x, e := beginAttempt(ctx, s.DB, h, c, id)
	if e != nil {
		return View{}, e
	}
	defer tx.Rollback()
	v, e := loadView(ctx, tx, c, id, a, x)
	if e != nil {
		return v, e
	}
	raw, _ := json.Marshal(cmd)
	sum := sha256.Sum256(raw)
	var prior []byte
	e = tx.QueryRowContext(ctx, "SELECT fingerprint FROM exam_attempt_commands WHERE center=$1 AND attempt_id=$2 AND request_id=$3", c, id, cmd.RequestID).Scan(&prior)
	if e == nil {
		if string(prior) != string(sum[:]) {
			return v, Conflict
		}
		if e = recordPresentation(ctx, tx, c, v); e != nil {
			return v, e
		}
		return v, tx.Commit()
	}
	if e != sql.ErrNoRows {
		return v, e
	}
	if v.Receipt != nil {
		if e = tx.Commit(); e != nil {
			return v, e
		}
		return v, Closed
	}
	if cmd.ExpectedRevision != v.Revision {
		return v, Conflict
	}
	if v.Position >= len(v.Questions) || cmd.QuestionID != v.Questions[v.Position].ID {
		return v, Invalid
	}
	if e = validateAnswer(ctx, tx, c, v, cmd.Answer); e != nil {
		return v, e
	}
	if cmd.NextPosition != nil {
		if *cmd.NextPosition >= len(v.Questions) || !exams.CanNavigate(x.content.Rules, v.Position, *cmd.NextPosition) {
			return v, Invalid
		}
	}
	if string(cmd.Answer) == "null" {
		delete(v.Answers, cmd.QuestionID)
	} else {
		v.Answers[cmd.QuestionID] = cmd.Answer
	}
	if cmd.NextPosition != nil {
		v.Position = *cmd.NextPosition
	}
	raw, _ = json.Marshal(v.Answers)
	// Recheck the clock after validation and file lookups, before accepting a write.
	v.ServerNow, e = clock(ctx, tx)
	if e != nil {
		return v, e
	}
	if !v.ServerNow.Before(v.DueAt) {
		return View{}, Closed
	}
	_, e = tx.ExecContext(ctx, "UPDATE exam_attempts SET answers=$3,position=$4,revision=revision+1 WHERE center=$1 AND id=$2", c, id, string(raw), v.Position)
	if e != nil {
		return v, e
	}
	v.Revision++
	_, e = tx.ExecContext(ctx, "INSERT INTO exam_attempt_commands VALUES($1,$2,$3,$4)", c, id, cmd.RequestID, sum[:])
	if e != nil {
		return v, e
	}
	if e = recordPresentation(ctx, tx, c, v); e != nil {
		return v, e
	}
	return v, tx.Commit()
}
func validateAnswer(ctx context.Context, tx *sql.Tx, c string, v View, answer json.RawMessage) error {
	if len(answer) == 0 || len(answer) > 1000000 {
		return Invalid
	}
	if string(answer) == "null" {
		return nil
	}
	q := v.Questions[v.Position]
	var key []byte
	var legacy sql.NullInt64
	if e := tx.QueryRowContext(ctx, "SELECT structured_key,answer_key FROM exam_questions WHERE center=$1 AND exam_id=$2 AND question_id=$3", c, v.ExamID, q.ID).Scan(&key, &legacy); e != nil {
		return e
	}
	if key == nil && legacy.Valid {
		key, _ = json.Marshal(questiontype.ChoiceKey{Correct: []string{fmt.Sprint("legacy-", legacy.Int64)}})
	}
	parsed, e := questiontype.Parse(questiontype.Spec{Version: q.FormatVersion, Kind: q.Kind, Prompt: q.Prompt, Points100: q.Points100, Body: q.Body, Key: key})
	if e != nil {
		return e
	}
	if _, e = parsed.Grade(answer); e != nil {
		return Invalid
	}
	if q.Kind == questiontype.File || q.Kind == questiontype.Artwork || q.Kind == questiontype.Essay {
		var written questiontype.WrittenAnswer
		if json.Unmarshal(answer, &written) != nil {
			return Invalid
		}
		for _, id := range written.FileIDs {
			var yes bool
			e = tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT FROM exam_attempt_files WHERE center=$1 AND attempt_id=$2 AND question_id=$3 AND id::text=$4)", c, v.ID, q.ID, id).Scan(&yes)
			if e != nil {
				return e
			}
			if !yes {
				return Invalid
			}
		}
	}
	return nil
}
func (s Store) Submit(ctx context.Context, h []byte, c, id string, revision int) (View, error) {
	tx, a, x, e := beginAttempt(ctx, s.DB, h, c, id)
	if e != nil {
		return View{}, e
	}
	defer tx.Rollback()
	v, e := loadView(ctx, tx, c, id, a, x)
	if e != nil {
		return v, e
	}
	if v.Receipt != nil {
		return v, tx.Commit()
	}
	if v.Revision != revision {
		return v, Conflict
	}
	v.ServerNow, e = clock(ctx, tx)
	if e != nil {
		return v, e
	}
	at, reason := v.ServerNow, "manual"
	if !at.Before(v.DueAt) {
		at, reason = v.DueAt, "timeout"
	}
	if e = seal(ctx, tx, c, &v, at, reason); e != nil {
		return v, e
	}
	return v, tx.Commit()
}

// Expire seals persisted answers even when the candidate never reconnects.
func (s Store) Expire(ctx context.Context) error {
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return e
	}
	defer tx.Rollback()
	rows, e := tx.QueryContext(ctx, "SELECT center,id,questions,answers,due_at FROM exam_attempts WHERE submitted_at IS NULL AND due_at<=clock_timestamp() ORDER BY due_at LIMIT 100 FOR UPDATE SKIP LOCKED")
	if e != nil {
		return e
	}
	type expired struct {
		c string
		v View
	}
	list := []expired{}
	for rows.Next() {
		var it expired
		var qs, answers []byte
		if e = rows.Scan(&it.c, &it.v.ID, &qs, &answers, &it.v.DueAt); e != nil {
			rows.Close()
			return e
		}
		if e = json.Unmarshal(qs, &it.v.Questions); e != nil {
			rows.Close()
			return e
		}
		if e = json.Unmarshal(answers, &it.v.Answers); e != nil {
			rows.Close()
			return e
		}
		list = append(list, it)
	}
	e = rows.Err()
	rows.Close()
	if e != nil {
		return e
	}
	for _, it := range list {
		if e = seal(ctx, tx, it.c, &it.v, it.v.DueAt, "timeout"); e != nil {
			return e
		}
	}
	return tx.Commit()
}
