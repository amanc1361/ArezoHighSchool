package marking

import (
	"arezo/internal/access"
	"arezo/internal/exams"
	"arezo/internal/questions/questiontype"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"errors"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"
)

type Store struct{ DB *sql.DB }
type record struct {
	sheet       Sheet
	attemptID   string
	content     exams.Content
	zone        *time.Location
	questions   []exams.Question
	answers     map[string]json.RawMessage
	policy      exams.Scoring
	initialized bool
}

func authorize(ctx context.Context, tx *sql.Tx, h []byte, c string) (access.Actor, bool, bool, error) {
	a, e := access.Require(ctx, tx, h, c, "answers.grade")
	grade := e == nil
	if e != nil && !errors.Is(e, access.Denied) {
		return a, false, false, e
	}
	b, other := access.Require(ctx, tx, h, c, "results.publish")
	publish := other == nil
	if other != nil && !errors.Is(other, access.Denied) {
		return a, false, false, other
	}
	if !grade && !publish {
		return a, false, false, access.Denied
	}
	if !grade {
		a = b
	}
	return a, grade, publish, nil
}
func load(ctx context.Context, tx *sql.Tx, c, id string) (record, error) {
	var r record
	var marks, questions, answers, content, policy []byte
	var zone string
	// All writers take the exam before the sheet, including bulk regrading.
	var examID string
	e := tx.QueryRowContext(ctx, `SELECT e.id FROM marking_sheets s JOIN exam_attempts a ON a.center=s.center AND a.id=s.attempt_id JOIN exams e ON e.center=a.center AND e.id=a.exam_id WHERE s.center=$1 AND s.id::text=$2 AND e.deleted_at IS NULL FOR SHARE OF e`, c, id).Scan(&examID)
	if e == sql.ErrNoRows {
		return r, Missing
	}
	if e != nil {
		return r, e
	}
	e = tx.QueryRowContext(ctx, `SELECT s.id,s.attempt_id,s.revision,s.initialized,s.key_version,s.publication_hold,s.marks,a.questions,a.answers,e.content,e.scoring,e.timezone FROM marking_sheets s JOIN exam_attempts a ON a.center=s.center AND a.id=s.attempt_id JOIN exams e ON e.center=a.center AND e.id=a.exam_id WHERE s.center=$1 AND s.id::text=$2 AND a.submitted_at IS NOT NULL AND e.deleted_at IS NULL FOR UPDATE OF s FOR SHARE OF e`, c, id).Scan(&r.sheet.ID, &r.attemptID, &r.sheet.Revision, &r.initialized, &r.sheet.KeyVersion, &r.sheet.PublicationHeld, &marks, &questions, &answers, &content, &policy, &zone)
	if e == sql.ErrNoRows {
		return r, Missing
	}
	if e != nil {
		return r, e
	}
	for _, pair := range []struct {
		raw []byte
		v   any
	}{{marks, &r.sheet.Marks}, {questions, &r.questions}, {answers, &r.answers}, {content, &r.content}, {policy, &r.policy}} {
		if e = json.Unmarshal(pair.raw, pair.v); e != nil {
			return r, e
		}
	}
	r.zone, e = time.LoadLocation(zone)
	r.sheet.Title = r.content.Title
	r.sheet.ResultMode = "manual"
	if r.content.Rules != nil {
		r.sheet.ResultMode = r.content.Rules.ResultMode
	}
	return r, e
}
func key(ctx context.Context, tx *sql.Tx, c, attempt, q string) (json.RawMessage, *int, error) {
	var raw []byte
	var old sql.NullInt64
	e := tx.QueryRowContext(ctx, `SELECT coalesce((SELECT overrides->q.question_id::text FROM marking_key_versions v WHERE v.center=q.center AND v.exam_id=q.exam_id ORDER BY version DESC LIMIT 1),q.structured_key),q.answer_key FROM exam_questions q JOIN exam_attempts a ON a.center=q.center AND a.exam_id=q.exam_id WHERE a.center=$1 AND a.id=$2 AND q.question_id=$3`, c, attempt, q).Scan(&raw, &old)
	if old.Valid {
		i := int(old.Int64)
		return raw, &i, e
	}
	return raw, nil, e
}
func audit(ctx context.Context, tx *sql.Tx, c, id string, actor any, revision int, action, reason string, payload any) error {
	raw, _ := json.Marshal(payload)
	_, e := tx.ExecContext(ctx, "INSERT INTO marking_events(center,sheet_id,actor_id,revision,action,reason,payload) VALUES($1,$2,$3,$4,$5,$6,$7)", c, id, actor, revision, action, reason, string(raw))
	return e
}
func initialize(ctx context.Context, tx *sql.Tx, c string, r *record) error {
	if r.initialized {
		return nil
	}
	var examID string
	if e := tx.QueryRowContext(ctx, "SELECT exam_id FROM exam_attempts WHERE center=$1 AND id=$2", c, r.attemptID).Scan(&examID); e != nil {
		return e
	}
	version, _, err := keyState(ctx, tx, c, examID)
	if err != nil {
		return err
	}
	r.sheet.KeyVersion = version
	r.sheet.PublicationHeld = r.sheet.KeyVersion > 0
	r.sheet.Marks = []Mark{}
	for _, q := range r.questions {
		private, old, e := key(ctx, tx, c, r.attemptID, q.ID)
		if e != nil {
			return e
		}
		m, e := initial(q, private, old, r.answers[q.ID], r.policy)
		if e != nil {
			return e
		}
		r.sheet.Marks = append(r.sheet.Marks, m)
	}
	raw, _ := json.Marshal(r.sheet.Marks)
	if _, e := tx.ExecContext(ctx, "UPDATE marking_sheets SET initialized=true,marks=$3,key_version=$4,publication_hold=$5 WHERE center=$1 AND id=$2", c, r.sheet.ID, string(raw), r.sheet.KeyVersion, r.sheet.PublicationHeld); e != nil {
		return e
	}
	r.initialized = true
	return audit(ctx, tx, c, r.sheet.ID, nil, r.sheet.Revision, "initialize", "تصحیح عینی از نسخهٔ ثابت آزمون", r.sheet.Marks)
}
func createRelease(ctx context.Context, tx *sql.Tx, c string, r *record, actor any, reason string) (Report, error) {
	out := report(r.content.Title, r.sheet.Revision, r.sheet.Marks, r.sheet.KeyVersion)
	blocked, err := publicationBlocked(ctx, tx, c, r.sheet.ID)
	if err != nil {
		return out, err
	}
	if blocked {
		return out, Pending
	}
	if out.Pending != 0 {
		return out, Pending
	}
	var existing int
	e := tx.QueryRowContext(ctx, "SELECT version FROM marking_releases WHERE center=$1 AND sheet_id=$2 AND revision=$3", c, r.sheet.ID, r.sheet.Revision).Scan(&existing)
	if e == nil {
		return readRelease(ctx, tx, c, r.sheet.ID, existing)
	}
	if e != sql.ErrNoRows {
		return out, e
	}
	if e = tx.QueryRowContext(ctx, "SELECT coalesce(max(version),0)+1 FROM marking_releases WHERE center=$1 AND sheet_id=$2", c, r.sheet.ID).Scan(&out.Version); e != nil {
		return out, e
	}
	if e = tx.QueryRowContext(ctx, "SELECT clock_timestamp()").Scan(&out.PublishedAt); e != nil {
		return out, e
	}
	raw, _ := json.Marshal(out)
	if _, e = tx.ExecContext(ctx, "INSERT INTO marking_releases(center,sheet_id,version,revision,payload,published_at) VALUES($1,$2,$3,$4,$5,$6)", c, r.sheet.ID, out.Version, out.Revision, string(raw), out.PublishedAt); e != nil {
		return out, e
	}
	if e = captureReleaseRubrics(ctx, tx, c, r, out.Version); e != nil {
		return out, e
	}
	if e = audit(ctx, tx, c, r.sheet.ID, actor, out.Revision, "release", reason, out); e != nil {
		return out, e
	}
	return out, nil
}
func readRelease(ctx context.Context, tx *sql.Tx, c, id string, version int) (Report, error) {
	var out Report
	var raw []byte
	e := tx.QueryRowContext(ctx, "SELECT payload FROM marking_releases WHERE center=$1 AND sheet_id=$2 AND ($3=0 OR version=$3) ORDER BY version DESC LIMIT 1", c, id, version).Scan(&raw)
	if e == sql.ErrNoRows {
		return out, Pending
	}
	if e != nil {
		return out, e
	}
	e = json.Unmarshal(raw, &out)
	return out, e
}
func automatic(ctx context.Context, tx *sql.Tx, c string, r *record) error {
	blocked, err := publicationBlocked(ctx, tx, c, r.sheet.ID)
	if err != nil {
		return err
	}
	if blocked {
		return nil
	}
	if r.sheet.PublicationHeld || r.sheet.ResultMode == "manual" || report(r.content.Title, r.sheet.Revision, r.sheet.Marks, r.sheet.KeyVersion).Pending != 0 {
		return nil
	}
	var exists bool
	if e := tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT FROM marking_releases WHERE center=$1 AND sheet_id=$2)", c, r.sheet.ID).Scan(&exists); e != nil {
		return e
	}
	if exists {
		return nil
	}
	var now time.Time
	if e := tx.QueryRowContext(ctx, "SELECT clock_timestamp()").Scan(&now); e != nil {
		return e
	}
	if !exams.ResultAvailable(r.content, r.zone, now, true, false) {
		return nil
	}
	_, e := createRelease(ctx, tx, c, r, nil, "انتشار نخست مطابق سیاست ذخیره‌شدهٔ آزمون")
	return e
}
func decorate(ctx context.Context, tx *sql.Tx, c string, r record, grade, publish bool) (Sheet, error) {
	out := r.sheet
	out.CanGrade = grade
	out.CanPublish = publish
	out.Tasks = []Task{}
	out.Files = []File{}
	out.Preview = report(out.Title, out.Revision, out.Marks, out.KeyVersion)
	if e := summaries(ctx, tx, c, &out); e != nil {
		return out, e
	}
	if e := tx.QueryRowContext(ctx, "SELECT coalesce(max(version),0),coalesce(max(revision),0) FROM marking_releases WHERE center=$1 AND sheet_id=$2", c, out.ID).Scan(&out.PublishedVersion, &out.PublishedRevision); e != nil {
		return out, e
	}
	if !grade {
		return out, nil
	}
	for _, q := range r.questions {
		if !manual(q.Kind) {
			continue
		}
		raw, old, e := key(ctx, tx, c, r.attemptID, q.ID)
		if e != nil {
			return out, e
		}
		var rubric questiontype.WrittenKey
		if e = json.Unmarshal(spec(q, raw, old).Key, &rubric); e != nil {
			return out, e
		}
		answer := r.answers[q.ID]
		if len(answer) == 0 {
			answer = blank(q.Kind)
		}
		out.Tasks = append(out.Tasks, Task{Question: q, Answer: answer, Rubric: rubric})
		var a questiontype.WrittenAnswer
		if e = json.Unmarshal(answer, &a); e != nil {
			return out, e
		}
		for _, id := range a.FileIDs {
			var f File
			e = tx.QueryRowContext(ctx, "SELECT id,question_id,mime FROM exam_attempt_files WHERE center=$1 AND attempt_id=$2 AND question_id=$3 AND id::text=$4", c, r.attemptID, q.ID, id).Scan(&f.ID, &f.QuestionID, &f.Mime)
			if e != nil {
				return out, e
			}
			out.Files = append(out.Files, f)
		}
	}
	// Filenames can reveal identities; expose numbered attachments in the blind queue.
	for i := range out.Files {
		out.Files[i].Name = "پیوست " + strconv.Itoa(i+1)
	}
	return out, nil
}
func validText(s string, max int) bool {
	return strings.TrimSpace(s) != "" && utf8.RuneCountInString(s) <= max
}
func (s Store) Read(ctx context.Context, h []byte, c, id string) (Sheet, error) {
	if !uuid.MatchString(id) {
		return Sheet{}, Missing
	}
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return Sheet{}, e
	}
	defer tx.Rollback()
	_, g, p, e := authorize(ctx, tx, h, c)
	if e != nil {
		return Sheet{}, e
	}
	r, e := load(ctx, tx, c, id)
	if e != nil {
		return Sheet{}, e
	}
	if e = initialize(ctx, tx, c, &r); e != nil {
		return Sheet{}, e
	}
	if e = automatic(ctx, tx, c, &r); e != nil {
		return Sheet{}, e
	}
	out, e := decorate(ctx, tx, c, r, g, p)
	if e != nil {
		return out, e
	}
	return out, tx.Commit()
}
func replay(ctx context.Context, tx *sql.Tx, c, id string, actor int64, request string, body any) ([]byte, int, bool, error) {
	raw, _ := json.Marshal(body)
	hash := sha256.Sum256(raw)
	var prior []byte
	var version int
	e := tx.QueryRowContext(ctx, "SELECT fingerprint,version FROM marking_commands WHERE center=$1 AND sheet_id=$2 AND actor_id=$3 AND request_id=$4", c, id, actor, request).Scan(&prior, &version)
	if e == nil {
		if string(prior) != string(hash[:]) {
			return nil, 0, false, Conflict
		}
		return hash[:], version, true, nil
	}
	if e != sql.ErrNoRows {
		return nil, 0, false, e
	}
	return hash[:], 0, false, nil
}
func command(ctx context.Context, tx *sql.Tx, c, id string, actor int64, request string, hash []byte, version int) error {
	_, e := tx.ExecContext(ctx, "INSERT INTO marking_commands VALUES($1,$2,$3,$4,$5,$6)", c, id, actor, request, hash, version)
	return e
}
func (s Store) Assess(ctx context.Context, h []byte, c, id, qid string, in Assessment) (Sheet, error) {
	if !uuid.MatchString(id) || !uuid.MatchString(qid) || !uuid.MatchString(in.RequestID) || in.ExpectedRevision < 1 || !validText(in.Reason, 2000) || utf8.RuneCountInString(in.Feedback) > 5000 {
		return Sheet{}, Invalid
	}
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return Sheet{}, e
	}
	defer tx.Rollback()
	a, g, p, e := authorize(ctx, tx, h, c)
	if e != nil {
		return Sheet{}, e
	}
	if !g {
		return Sheet{}, access.Denied
	}
	r, e := load(ctx, tx, c, id)
	if e != nil {
		return Sheet{}, e
	}
	if e = initialize(ctx, tx, c, &r); e != nil {
		return Sheet{}, e
	}
	hash, _, done, e := replay(ctx, tx, c, id, a.ID, in.RequestID, struct {
		Question   string
		Assessment Assessment
	}{qid, in})
	if e != nil {
		return Sheet{}, e
	}
	if !done {
		blocked, err := openReview(ctx, tx, c, id)
		if err != nil {
			return Sheet{}, err
		}
		if blocked {
			return Sheet{}, Pending
		}
		if r.sheet.Revision != in.ExpectedRevision {
			return Sheet{}, Conflict
		}
		found := false
		for i, q := range r.questions {
			if q.ID != qid {
				continue
			}
			if !manual(q.Kind) {
				return Sheet{}, Invalid
			}
			private, old, e := key(ctx, tx, c, r.attemptID, qid)
			if e != nil {
				return Sheet{}, e
			}
			parsed, e := questiontype.Parse(spec(q, private, old))
			if e != nil {
				return Sheet{}, e
			}
			score, e := parsed.Assess(in.Scores)
			if e != nil {
				return Sheet{}, Invalid
			}
			r.sheet.Marks[i].Score100 = score.Score100
			r.sheet.Marks[i].Criteria = in.Scores
			r.sheet.Marks[i].Feedback = in.Feedback
			found = true
			break
		}
		if !found {
			return Sheet{}, Invalid
		}
		r.sheet.Revision++
		raw, _ := json.Marshal(r.sheet.Marks)
		if _, e = tx.ExecContext(ctx, "UPDATE marking_sheets SET revision=$3,marks=$4 WHERE center=$1 AND id=$2", c, id, r.sheet.Revision, string(raw)); e != nil {
			return Sheet{}, e
		}
		if e = audit(ctx, tx, c, id, a.ID, r.sheet.Revision, "assess", in.Reason, in); e != nil {
			return Sheet{}, e
		}
		if e = command(ctx, tx, c, id, a.ID, in.RequestID, hash, 0); e != nil {
			return Sheet{}, e
		}
	}
	if e = automatic(ctx, tx, c, &r); e != nil {
		return Sheet{}, e
	}
	out, e := decorate(ctx, tx, c, r, g, p)
	if e != nil {
		return out, e
	}
	return out, tx.Commit()
}
func (s Store) Publish(ctx context.Context, h []byte, c, id string, in Publication) (Report, error) {
	if !uuid.MatchString(id) || !uuid.MatchString(in.RequestID) || in.ExpectedRevision < 1 || !validText(in.Reason, 2000) {
		return Report{}, Invalid
	}
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return Report{}, e
	}
	defer tx.Rollback()
	a, _, p, e := authorize(ctx, tx, h, c)
	if e != nil {
		return Report{}, e
	}
	if !p {
		return Report{}, access.Denied
	}
	r, e := load(ctx, tx, c, id)
	if e != nil {
		return Report{}, e
	}
	if e = initialize(ctx, tx, c, &r); e != nil {
		return Report{}, e
	}
	hash, version, done, e := replay(ctx, tx, c, id, a.ID, in.RequestID, in)
	if e != nil {
		return Report{}, e
	}
	if done {
		out, e := readRelease(ctx, tx, c, id, version)
		if e != nil {
			return out, e
		}
		return out, tx.Commit()
	}
	if r.sheet.Revision != in.ExpectedRevision {
		return Report{}, Conflict
	}
	var now time.Time
	if e = tx.QueryRowContext(ctx, "SELECT clock_timestamp()").Scan(&now); e != nil {
		return Report{}, e
	}
	if !exams.ResultAvailable(r.content, r.zone, now, report(r.content.Title, r.sheet.Revision, r.sheet.Marks, r.sheet.KeyVersion).Pending == 0, true) {
		return Report{}, Pending
	}
	out, e := createRelease(ctx, tx, c, &r, a.ID, in.Reason)
	if e != nil {
		return out, e
	}
	if _, e = tx.ExecContext(ctx, "UPDATE marking_sheets SET publication_hold=false WHERE center=$1 AND id=$2", c, id); e != nil {
		return out, e
	}
	if e = command(ctx, tx, c, id, a.ID, in.RequestID, hash, out.Version); e != nil {
		return out, e
	}
	return out, tx.Commit()
}
