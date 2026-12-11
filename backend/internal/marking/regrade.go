package marking

import (
	"arezo/internal/access"
	"arezo/internal/exams"
	"arezo/internal/questions"
	"arezo/internal/questions/questiontype"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"reflect"
	"time"
)

func regradeActor(ctx context.Context, tx *sql.Tx, h []byte, c string) (access.Actor, error) {
	a, e := access.Require(ctx, tx, h, c, "results.regrade")
	if e != nil {
		return a, e
	}
	_, e = access.Require(ctx, tx, h, c, "questions.keys")
	return a, e
}
func keyState(ctx context.Context, tx *sql.Tx, c, exam string) (int, map[string]json.RawMessage, error) {
	var version int
	var raw []byte
	overrides := map[string]json.RawMessage{}
	e := tx.QueryRowContext(ctx, "SELECT version,overrides FROM marking_key_versions WHERE center=$1 AND exam_id=$2 ORDER BY version DESC LIMIT 1", c, exam).Scan(&version, &raw)
	if e == sql.ErrNoRows {
		return 0, overrides, nil
	}
	if e != nil {
		return 0, nil, e
	}
	e = json.Unmarshal(raw, &overrides)
	return version, overrides, e
}
func lockRegradeExam(ctx context.Context, tx *sql.Tx, c, exam string, write bool) (string, error) {
	var title string
	lock := " FOR SHARE"
	if write {
		lock = " FOR UPDATE"
	}
	e := tx.QueryRowContext(ctx, "SELECT content->>'title' FROM exams WHERE center=$1 AND id::text=$2 AND published_at IS NOT NULL AND deleted_at IS NULL"+lock, c, exam).Scan(&title)
	if e == sql.ErrNoRows {
		e = Missing
	}
	return title, e
}
func normalizedQuestion(q exams.Question) exams.Question {
	if q.Kind == "" {
		q.Kind = questiontype.SingleChoice
		q.FormatVersion = 1
		b := questiontype.ChoiceBody{FixedOrder: q.FixedOptions, Options: []questiontype.Option{}}
		for i, t := range q.Choices {
			b.Options = append(b.Options, questiontype.Option{ID: fmt.Sprint("legacy-", i), Text: t})
		}
		q.Body, _ = json.Marshal(b)
	}
	return q
}
func regradeQuestions(ctx context.Context, tx *sql.Tx, c, exam string, overrides map[string]json.RawMessage) ([]KeyQuestion, error) {
	out := []KeyQuestion{}
	rows, e := tx.QueryContext(ctx, "SELECT question_id,question_version,content,structured_key,answer_key FROM exam_questions WHERE center=$1 AND exam_id=$2 ORDER BY position", c, exam)
	if e != nil {
		return out, e
	}
	defer rows.Close()
	for rows.Next() {
		var q exams.Question
		var content, key []byte
		var legacy sql.NullInt64
		if e = rows.Scan(&q.ID, &q.Version, &content, &key, &legacy); e != nil {
			return out, e
		}
		if e = json.Unmarshal(content, &q); e != nil {
			return out, e
		}
		q = normalizedQuestion(q)
		if manual(q.Kind) {
			continue
		}
		if v, ok := overrides[q.ID]; ok {
			key = v
		} else if key == nil && legacy.Valid {
			key, _ = json.Marshal(questiontype.ChoiceKey{Correct: []string{fmt.Sprint("legacy-", legacy.Int64)}})
		}
		out = append(out, KeyQuestion{Question: q, Key: key})
	}
	return out, rows.Err()
}
func canonical(raw json.RawMessage) (json.RawMessage, error) {
	var value any
	if e := json.Unmarshal(raw, &value); e != nil {
		return nil, Invalid
	}
	b, e := json.Marshal(value)
	return b, e
}
func cohortCount(ctx context.Context, tx *sql.Tx, c, exam string) (int, int, error) {
	var submitted, unsubmitted int
	e := tx.QueryRowContext(ctx, "SELECT count(*) FILTER(WHERE submitted_at IS NOT NULL),count(*) FILTER(WHERE submitted_at IS NULL) FROM exam_attempts WHERE center=$1 AND exam_id=$2", c, exam).Scan(&submitted, &unsubmitted)
	return submitted, unsubmitted, e
}
func (s Store) RegradeExam(ctx context.Context, h []byte, c, exam string) (RegradeExam, error) {
	out := RegradeExam{ExamID: exam, Limit: RegradeLimit}
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	if _, e = regradeActor(ctx, tx, h, c); e != nil {
		return out, e
	}
	out.Title, e = lockRegradeExam(ctx, tx, c, exam, false)
	if e != nil {
		return out, e
	}
	var overrides map[string]json.RawMessage
	out.KeyVersion, overrides, e = keyState(ctx, tx, c, exam)
	if e != nil {
		return out, e
	}
	out.Questions, e = regradeQuestions(ctx, tx, c, exam, overrides)
	if e != nil {
		return out, e
	}
	out.Submitted, out.Unsubmitted, e = cohortCount(ctx, tx, c, exam)
	return out, e
}

// RegradeImage serves only images in the published objective-question snapshots.
// It does not grant access to unrelated bank assets or candidate attachments.
func (s Store) RegradeImage(ctx context.Context, h []byte, c, exam, image string) (string, []byte, error) {
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return "", nil, e
	}
	defer tx.Rollback()
	if _, e = regradeActor(ctx, tx, h, c); e != nil {
		return "", nil, e
	}
	if _, e = lockRegradeExam(ctx, tx, c, exam, false); e != nil {
		return "", nil, e
	}
	qs, e := regradeQuestions(ctx, tx, c, exam, nil)
	if e != nil {
		return "", nil, e
	}
	for _, item := range qs {
		q := item.Question
		if q.ImageID == image || q.Reference != nil && q.Reference.ImageID == image {
			typ, data, e := (questions.Postgres{DB: s.DB}).LoadReference(ctx, c, image, q.ID, q.Version)
			if errors.Is(e, questions.Missing) {
				e = Missing
			}
			return typ, data, e
		}
	}
	return "", nil, Missing
}
func (s Store) RegradeCatalog(ctx context.Context, h []byte, c string, page int) (RegradeCatalog, error) {
	if page < 1 {
		page = 1
	}
	if page > 100000 {
		page = 100000
	}
	out := RegradeCatalog{Items: []RegradeCatalogItem{}, Page: page, PageSize: 20}
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	if _, e = regradeActor(ctx, tx, h, c); e != nil {
		return out, e
	}
	if e = tx.QueryRowContext(ctx, "SELECT count(*) FROM exams WHERE center=$1 AND deleted_at IS NULL AND published_at IS NOT NULL", c).Scan(&out.Total); e != nil {
		return out, e
	}
	rows, e := tx.QueryContext(ctx, `SELECT e.id,e.content->>'title',(SELECT coalesce(max(version),0) FROM marking_key_versions v WHERE v.center=e.center AND v.exam_id=e.id),(SELECT count(*) FROM exam_attempts a WHERE a.center=e.center AND a.exam_id=e.id AND a.submitted_at IS NOT NULL) FROM exams e WHERE center=$1 AND deleted_at IS NULL AND published_at IS NOT NULL ORDER BY e.created_at DESC,e.id LIMIT 20 OFFSET $2`, c, (page-1)*20)
	if e != nil {
		return out, e
	}
	defer rows.Close()
	for rows.Next() {
		var v RegradeCatalogItem
		if e = rows.Scan(&v.ExamID, &v.Title, &v.KeyVersion, &v.Submitted); e != nil {
			return out, e
		}
		out.Items = append(out.Items, v)
	}
	return out, rows.Err()
}

// sources does not initialize or change grades. It computes a temporary baseline
// for uninitialized sheets and fingerprints every current grading dependency.
func sources(ctx context.Context, tx *sql.Tx, c, exam string, changes map[string]json.RawMessage) ([]regradeSource, string, int, error) {
	submitted, unsubmitted, e := cohortCount(ctx, tx, c, exam)
	if e != nil {
		return nil, "", 0, e
	}
	if submitted < 1 || submitted > RegradeLimit {
		return nil, "", 0, Invalid
	}
	var content, policy []byte
	var title, zone string
	if e = tx.QueryRowContext(ctx, "SELECT content,scoring,content->>'title',timezone FROM exams WHERE center=$1 AND id=$2", c, exam).Scan(&content, &policy, &title, &zone); e != nil {
		return nil, "", 0, e
	}
	version, _, e := keyState(ctx, tx, c, exam)
	if e != nil {
		return nil, "", 0, e
	}
	rows, e := tx.QueryContext(ctx, `SELECT s.id,s.attempt_id,s.revision,s.initialized,s.key_version,s.publication_hold,s.marks,a.questions,a.answers,(SELECT coalesce(max(version),0) FROM marking_releases r WHERE r.center=s.center AND r.sheet_id=s.id) FROM marking_sheets s JOIN exam_attempts a ON a.center=s.center AND a.id=s.attempt_id WHERE a.center=$1 AND a.exam_id=$2 AND a.submitted_at IS NOT NULL ORDER BY s.id`, c, exam)
	if e != nil {
		return nil, "", 0, e
	}
	out := []regradeSource{}
	for rows.Next() {
		var v regradeSource
		var marks, questions, answers []byte
		v.exam = exam
		v.r.sheet.Title = title
		if e = rows.Scan(&v.r.sheet.ID, &v.r.attemptID, &v.r.sheet.Revision, &v.r.initialized, &v.r.sheet.KeyVersion, &v.r.sheet.PublicationHeld, &marks, &questions, &answers, &v.row.PublishedVersion); e != nil {
			rows.Close()
			return nil, "", 0, e
		}
		for _, pair := range []struct {
			b []byte
			v any
		}{{marks, &v.r.sheet.Marks}, {questions, &v.r.questions}, {answers, &v.r.answers}, {content, &v.r.content}, {policy, &v.r.policy}} {
			if e = json.Unmarshal(pair.b, pair.v); e != nil {
				rows.Close()
				return nil, "", 0, e
			}
		}
		out = append(out, v)
	}
	e = rows.Err()
	rows.Close()
	if e != nil {
		return nil, "", 0, e
	}
	if len(out) != submitted {
		return nil, "", 0, Conflict
	}
	type dependency struct {
		ID                              string
		Revision, KeyVersion, Published int
		Held, Blocked                   bool
		Marks                           []Mark
	}
	deps := []dependency{}
	for i := range out {
		v := &out[i]
		if !v.r.initialized {
			v.r.sheet.Marks = []Mark{}
			v.r.sheet.KeyVersion = version
			v.r.sheet.PublicationHeld = version > 0
			for _, q := range v.r.questions {
				private, old, e := key(ctx, tx, c, v.r.attemptID, q.ID)
				if e != nil {
					return nil, "", 0, e
				}
				m, e := initial(q, private, old, v.r.answers[q.ID], v.r.policy)
				if e != nil {
					return nil, "", 0, e
				}
				v.r.sheet.Marks = append(v.r.sheet.Marks, m)
			}
		}
		v.before = append([]Mark(nil), v.r.sheet.Marks...)
		v.after = append([]Mark(nil), v.before...)
		v.row.SheetID = v.r.sheet.ID
		v.row.Revision = v.r.sheet.Revision
		v.row.KeyVersion = v.r.sheet.KeyVersion
		v.row.Blocked, e = publicationBlocked(ctx, tx, c, v.row.SheetID)
		if e != nil {
			return nil, "", 0, e
		}
		for j, q := range v.r.questions {
			private, ok := changes[q.ID]
			if !ok {
				continue
			}
			if manual(q.Kind) {
				return nil, "", 0, Invalid
			}
			m, e := initial(q, private, nil, v.r.answers[q.ID], v.r.policy)
			if e != nil {
				return nil, "", 0, e
			}
			m.Feedback = v.before[j].Feedback
			v.after[j] = m
			if !reflect.DeepEqual(m.Score100, v.before[j].Score100) {
				v.row.ChangedQuestions++
			}
		}
		before := report(title, v.r.sheet.Revision, v.before, v.r.sheet.KeyVersion)
		after := report(title, v.r.sheet.Revision+1, v.after, version+1)
		v.row.Before100 = before.Score100
		v.row.After100 = after.Score100
		v.row.Pending = after.Pending
		if before.Score100 != nil && after.Score100 != nil {
			delta := *after.Score100 - *before.Score100
			v.row.Delta100 = &delta
		}
		deps = append(deps, dependency{ID: v.row.SheetID, Revision: v.row.Revision, KeyVersion: v.row.KeyVersion, Published: v.row.PublishedVersion, Held: v.r.sheet.PublicationHeld, Blocked: v.row.Blocked, Marks: v.before})
	}
	raw, _ := json.Marshal(struct {
		Sources     []dependency
		Unsubmitted int
	}{deps, unsubmitted})
	sum := sha256.Sum256(raw)
	return out, hex.EncodeToString(sum[:]), unsubmitted, nil
}
func batchRead(ctx context.Context, tx *sql.Tx, c, id string, actor int64, lock bool) (RegradeBatch, string, error) {
	var out RegradeBatch
	var payload []byte
	var at sql.NullTime
	var version sql.NullInt64
	var hash string
	suffix := ""
	if lock {
		suffix = " FOR UPDATE OF b"
	}
	e := tx.QueryRowContext(ctx, "SELECT b.preview,b.applied_at,b.target_version,b.roster_hash FROM marking_regrade_batches b JOIN exams e ON e.center=b.center AND e.id=b.exam_id WHERE b.center=$1 AND b.id::text=$2 AND b.actor_id=$3 AND e.deleted_at IS NULL"+suffix, c, id, actor).Scan(&payload, &at, &version, &hash)
	if e == sql.ErrNoRows {
		return out, hash, Missing
	}
	if e != nil {
		return out, hash, e
	}
	if e = json.Unmarshal(payload, &out); e != nil {
		return out, hash, e
	}
	if at.Valid {
		out.AppliedAt = &at.Time
	}
	if version.Valid {
		v := int(version.Int64)
		out.TargetVersion = &v
	}
	var now time.Time
	if e = tx.QueryRowContext(ctx, "SELECT clock_timestamp()").Scan(&now); e != nil {
		return out, hash, e
	}
	out.CanApply = out.AppliedAt == nil && out.Total > 0 && out.Blocked == 0 && now.Before(out.ExpiresAt)
	return out, hash, nil
}
func (s Store) RegradeBatch(ctx context.Context, h []byte, c, id string) (RegradeBatch, error) {
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return RegradeBatch{}, e
	}
	defer tx.Rollback()
	a, e := regradeActor(ctx, tx, h, c)
	if e != nil {
		return RegradeBatch{}, e
	}
	v, _, e := batchRead(ctx, tx, c, id, a.ID, false)
	return v, e
}
func (s Store) RegradePreview(ctx context.Context, h []byte, c, exam string, in RegradeRequest) (RegradeBatch, error) {
	if !uuid.MatchString(exam) || !uuid.MatchString(in.RequestID) || in.ExpectedKeyVersion < 0 || !validText(in.Reason, 2000) || len(in.Changes) < 1 || len(in.Changes) > 200 {
		return RegradeBatch{}, Invalid
	}
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return RegradeBatch{}, e
	}
	defer tx.Rollback()
	a, e := regradeActor(ctx, tx, h, c)
	if e != nil {
		return RegradeBatch{}, e
	}
	raw, _ := json.Marshal(struct {
		Exam    string
		Request RegradeRequest
	}{exam, in})
	fp := sha256.Sum256(raw)
	if _, e = tx.ExecContext(ctx, "SELECT pg_advisory_xact_lock(hashtextextended($1,0))", c+":"+fmt.Sprint(a.ID)+":"+in.RequestID); e != nil {
		return RegradeBatch{}, e
	}
	var oldID string
	var oldHash []byte
	e = tx.QueryRowContext(ctx, "SELECT id,fingerprint FROM marking_regrade_batches WHERE center=$1 AND actor_id=$2 AND request_id=$3", c, a.ID, in.RequestID).Scan(&oldID, &oldHash)
	if e == nil {
		if string(oldHash) != string(fp[:]) {
			return RegradeBatch{}, Conflict
		}
		out, _, e := batchRead(ctx, tx, c, oldID, a.ID, false)
		return out, e
	}
	if e != sql.ErrNoRows {
		return RegradeBatch{}, e
	}
	title, e := lockRegradeExam(ctx, tx, c, exam, false)
	if e != nil {
		return RegradeBatch{}, e
	}
	version, overrides, e := keyState(ctx, tx, c, exam)
	if e != nil {
		return RegradeBatch{}, e
	}
	if version != in.ExpectedKeyVersion {
		return RegradeBatch{}, Conflict
	}
	questions, e := regradeQuestions(ctx, tx, c, exam, overrides)
	if e != nil {
		return RegradeBatch{}, e
	}
	byID := map[string]KeyQuestion{}
	for _, q := range questions {
		byID[q.Question.ID] = q
	}
	changes := map[string]json.RawMessage{}
	different := false
	for _, change := range in.Changes {
		q, ok := byID[change.QuestionID]
		if !ok || changes[change.QuestionID] != nil {
			return RegradeBatch{}, Invalid
		}
		if _, e = questiontype.Parse(spec(q.Question, change.Key, nil)); e != nil {
			return RegradeBatch{}, Invalid
		}
		next, e := canonical(change.Key)
		if e != nil {
			return RegradeBatch{}, e
		}
		prior, e := canonical(q.Key)
		if e != nil {
			return RegradeBatch{}, e
		}
		if string(next) != string(prior) {
			different = true
		}
		changes[change.QuestionID] = next
	}
	if !different {
		return RegradeBatch{}, Invalid
	}
	cohort, hash, unsubmitted, e := sources(ctx, tx, c, exam, changes)
	if e != nil {
		return RegradeBatch{}, e
	}
	out := RegradeBatch{ExamID: exam, Title: title, BaseVersion: version, Reason: in.Reason, Changes: in.Changes, Rows: []RegradeRow{}, Total: len(cohort), Unsubmitted: unsubmitted}
	if e = tx.QueryRowContext(ctx, "SELECT gen_random_uuid()::text,clock_timestamp()").Scan(&out.ID, &out.CreatedAt); e != nil {
		return out, e
	}
	out.ExpiresAt = out.CreatedAt.Add(15 * time.Minute)
	for _, v := range cohort {
		out.Rows = append(out.Rows, v.row)
		if v.row.ChangedQuestions > 0 {
			out.Changed++
		}
		if v.row.Blocked {
			out.Blocked++
		}
	}
	out.CanApply = out.Blocked == 0
	payload, _ := json.Marshal(out)
	changeJSON, _ := json.Marshal(changes)
	_, e = tx.ExecContext(ctx, "INSERT INTO marking_regrade_batches(center,id,exam_id,actor_id,request_id,base_version,fingerprint,roster_hash,reason,changes,preview,created_at,expires_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)", c, out.ID, exam, a.ID, in.RequestID, version, fp[:], hash, in.Reason, string(changeJSON), string(payload), out.CreatedAt, out.ExpiresAt)
	if e != nil {
		return out, e
	}
	for _, v := range cohort {
		before, _ := json.Marshal(v.before)
		after, _ := json.Marshal(v.after)
		_, e = tx.ExecContext(ctx, "INSERT INTO marking_regrade_rows VALUES($1,$2,$3,$4,$5,$6,$7)", c, out.ID, v.row.SheetID, v.row.Revision, v.row.KeyVersion, string(before), string(after))
		if e != nil {
			return out, e
		}
	}
	return out, tx.Commit()
}
func (s Store) RegradeApply(ctx context.Context, h []byte, c, id string, confirmed bool) (RegradeBatch, error) {
	if !confirmed || !uuid.MatchString(id) {
		return RegradeBatch{}, Invalid
	}
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return RegradeBatch{}, e
	}
	defer tx.Rollback()
	a, e := regradeActor(ctx, tx, h, c)
	if e != nil {
		return RegradeBatch{}, e
	}
	var exam string
	e = tx.QueryRowContext(ctx, "SELECT exam_id FROM marking_regrade_batches WHERE center=$1 AND id::text=$2 AND actor_id=$3", c, id, a.ID).Scan(&exam)
	if e == sql.ErrNoRows {
		return RegradeBatch{}, Missing
	}
	if e != nil {
		return RegradeBatch{}, e
	}
	if _, e = lockRegradeExam(ctx, tx, c, exam, true); e != nil {
		return RegradeBatch{}, e
	}
	out, expected, e := batchRead(ctx, tx, c, id, a.ID, true)
	if e != nil {
		return out, e
	}
	if out.AppliedAt != nil {
		return out, tx.Commit()
	}
	var now time.Time
	if e = tx.QueryRowContext(ctx, "SELECT clock_timestamp()").Scan(&now); e != nil {
		return out, e
	}
	if !now.Before(out.ExpiresAt) {
		return out, Expired
	}
	if out.Blocked > 0 {
		return out, Pending
	}
	// Freeze both submitted and active attempts. The expiry worker can otherwise
	// turn an active attempt into a newly submitted cohort member during apply.
	rows, e := tx.QueryContext(ctx, "SELECT id FROM exam_attempts WHERE center=$1 AND exam_id=$2 ORDER BY id FOR UPDATE", c, exam)
	if e != nil {
		return out, e
	}
	for rows.Next() {
		var ignored string
		if e = rows.Scan(&ignored); e != nil {
			rows.Close()
			return out, e
		}
	}
	e = rows.Err()
	rows.Close()
	if e != nil {
		return out, e
	}
	rows, e = tx.QueryContext(ctx, "SELECT s.id FROM marking_sheets s JOIN exam_attempts a ON a.center=s.center AND a.id=s.attempt_id WHERE a.center=$1 AND a.exam_id=$2 ORDER BY s.id FOR UPDATE OF s", c, exam)
	if e != nil {
		return out, e
	}
	for rows.Next() {
		var ignored string
		if e = rows.Scan(&ignored); e != nil {
			rows.Close()
			return out, e
		}
	}
	e = rows.Err()
	rows.Close()
	if e != nil {
		return out, e
	}
	version, overrides, e := keyState(ctx, tx, c, exam)
	if e != nil {
		return out, e
	}
	if version != out.BaseVersion {
		return out, Conflict
	}
	changes := map[string]json.RawMessage{}
	for _, q := range out.Changes {
		changes[q.QuestionID] = q.Key
	}
	cohort, actual, _, e := sources(ctx, tx, c, exam, changes)
	if e != nil {
		return out, e
	}
	if actual != expected || len(cohort) != out.Total {
		return out, Conflict
	}
	for _, v := range cohort {
		if v.row.Blocked {
			return out, Pending
		}
	}
	for q, k := range changes {
		overrides[q] = k
	}
	raw, _ := json.Marshal(overrides)
	next := version + 1
	if _, e = tx.ExecContext(ctx, "INSERT INTO marking_key_versions(center,exam_id,version,batch_id,overrides) VALUES($1,$2,$3,$4,$5)", c, exam, next, id, string(raw)); e != nil {
		return out, e
	}
	for _, v := range cohort {
		marks, _ := json.Marshal(v.after)
		_, e = tx.ExecContext(ctx, "UPDATE marking_sheets SET revision=revision+1,initialized=true,key_version=$3,publication_hold=true,marks=$4 WHERE center=$1 AND id=$2", c, v.row.SheetID, next, string(marks))
		if e != nil {
			return out, e
		}
		if e = audit(ctx, tx, c, v.row.SheetID, a.ID, v.row.Revision+1, "regrade", out.Reason, struct {
			Batch                             string
			Before, After                     []Mark
			BeforeKeyVersion, AfterKeyVersion int
		}{id, v.before, v.after, v.row.KeyVersion, next}); e != nil {
			return out, e
		}
	}
	if e = tx.QueryRowContext(ctx, "UPDATE marking_regrade_batches SET applied_at=clock_timestamp(),target_version=$3 WHERE center=$1 AND id=$2 RETURNING applied_at", c, id, next).Scan(&now); e != nil {
		return out, e
	}
	out.AppliedAt = &now
	out.TargetVersion = &next
	out.CanApply = false
	return out, tx.Commit()
}
