package exams

import (
	"arezo/internal/access"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"errors"
	"strconv"
	"time"
	_ "time/tzdata"
)

type Postgres struct{ DB *sql.DB }

func staff(ctx context.Context, tx *sql.Tx, h []byte, center string) (access.Actor, error) {
	a, e := access.Require(ctx, tx, h, center, "exams.design")
	if errors.Is(e, access.Denied) {
		return access.Require(ctx, tx, h, center, "exams.publish")
	}
	return a, e
}
func allowed(ctx context.Context, tx *sql.Tx, id int64, center, code string) (bool, error) {
	var yes bool
	e := tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT FROM effective_permissions WHERE account_id=$1 AND center=$2 AND code=$3)", id, center, code).Scan(&yes)
	return yes, e
}
func localWindow(ctx context.Context, tx *sql.Tx, center string, p Content) (string, time.Time, time.Time, error) {
	var zone string
	if e := tx.QueryRowContext(ctx, "SELECT timezone FROM centers WHERE slug=$1", center).Scan(&zone); e != nil {
		return "", time.Time{}, time.Time{}, e
	}
	location, e := time.LoadLocation(zone)
	if e != nil {
		return "", time.Time{}, time.Time{}, e
	}
	start, e1 := time.ParseInLocation("2006-01-02T15:04", p.OpensLocal, location)
	end, e2 := time.ParseInLocation("2006-01-02T15:04", p.ClosesLocal, location)
	if e1 != nil || e2 != nil || !end.After(start) {
		return "", start, end, Invalid
	}
	return zone, start, end, nil
}
func readContent(ctx context.Context, tx *sql.Tx, center, id string, lock bool) (Preview, int64, error) {
	p := Preview{Questions: []Question{}, Warnings: []string{}}
	var author int64
	var raw, policy []byte
	var published sql.NullTime
	var opens, closes sql.NullTime
	var zone sql.NullString
	suffix := ""
	if lock {
		suffix = " FOR UPDATE OF e"
	}
	e := tx.QueryRowContext(ctx, "SELECT e.id,e.revision,e.author_id,a.display_name,e.content,e.published_at,e.opens_at,e.closes_at,e.timezone,e.scoring FROM exams e JOIN accounts a ON a.id=e.author_id WHERE e.deleted_at IS NULL AND e.center=$1 AND e.id::text=$2"+suffix, center, id).Scan(&p.ID, &p.Revision, &author, &p.Author, &raw, &published, &opens, &closes, &zone, &policy)
	if errors.Is(e, sql.ErrNoRows) {
		return p, author, Missing
	}
	if e != nil {
		return p, author, e
	}
	if e = json.Unmarshal(raw, &p.Content); e != nil {
		return p, author, e
	}
	if e = json.Unmarshal(policy, &p.Scoring); e != nil {
		return p, author, e
	}
	if published.Valid {
		p.PublishedAt = published.Time.UTC().Format(time.RFC3339)
		p.OpensAt = opens.Time.UTC().Format(time.RFC3339)
		p.ClosesAt = closes.Time.UTC().Format(time.RFC3339)
		p.Timezone = zone.String
	}
	return p, author, nil
}
func selectedQuestions(ctx context.Context, tx *sql.Tx, center string, p Content) ([]Question, error) {
	list := make([]Question, 0, len(p.Questions))
	for _, selected := range p.Questions {
		var q Question
		var raw []byte
		e := tx.QueryRowContext(ctx, "SELECT v.question_id,v.version,v.content,v.course_id IS NULL FROM question_versions v JOIN questions q ON q.center=v.center AND q.id=v.question_id WHERE v.center=$1 AND v.question_id::text=$2 AND v.version=$3 AND coalesce(v.content->>'kind','single_choice')='single_choice' AND q.deleted_at IS NULL FOR SHARE OF q", center, selected.ID, selected.Version).Scan(&q.ID, &q.Version, &raw, &q.NeedsMapping)
		if errors.Is(e, sql.ErrNoRows) {
			return nil, Invalid
		}
		if e != nil {
			return nil, e
		}
		if e = json.Unmarshal(raw, &q); e != nil {
			return nil, e
		}
		list = append(list, q)
	}
	return list, nil
}
func audience(ctx context.Context, tx *sql.Tx, center string, p Content) (int, error) {
	if e := validateAudience(ctx, tx, center, p); e != nil {
		return 0, e
	}
	return resolvedAudience(ctx, tx, center, p)
}
func resolvedAudience(ctx context.Context, tx *sql.Tx, center string, p Content) (int, error) {
	raw, _ := json.Marshal(p)
	var count int
	e := tx.QueryRowContext(ctx, "SELECT count(*) FROM exam_audience_members($1,$2::jsonb)", center, string(raw)).Scan(&count)
	return count, e
}
func hydrate(ctx context.Context, tx *sql.Tx, a access.Actor, center string, p Preview, owner int64) (Preview, error) {
	var e error
	p.CanEdit, e = allowed(ctx, tx, a.ID, center, "exams.design")
	if e != nil {
		return p, e
	}
	p.CanEdit = p.CanEdit && a.ID == owner && p.PublishedAt == ""
	p.CanPublish, e = allowed(ctx, tx, a.ID, center, "exams.publish")
	if e != nil {
		return p, e
	}
	p.CanPublish = p.CanPublish && p.PublishedAt == ""
	var start, end time.Time
	if p.PublishedAt == "" {
		p.Timezone, start, end, e = localWindow(ctx, tx, center, p.Content)
		if e != nil {
			return p, e
		}
		p.OpensAt = start.UTC().Format(time.RFC3339)
		p.ClosesAt = end.UTC().Format(time.RFC3339)
	} else {
		start, _ = time.Parse(time.RFC3339, p.OpensAt)
		end, _ = time.Parse(time.RFC3339, p.ClosesAt)
	}
	if p.PublishedAt == "" {
		p.Audience, e = audience(ctx, tx, center, p.Content)
	} else {
		p.Audience, e = resolvedAudience(ctx, tx, center, p.Content)
	}
	if e != nil && !errors.Is(e, Invalid) {
		return p, e
	}
	if e != nil {
		p.Audience = 0
		p.Warnings = append(p.Warnings, "بعضی مخاطبان قبلی دیگر در مرکز فعال نیستند.")
	}
	if p.PublishedAt == "" {
		p.Questions, e = selectedQuestions(ctx, tx, center, p.Content)
	} else {
		rows, err := tx.QueryContext(ctx, "SELECT question_id,question_version,content FROM exam_questions WHERE center=$1 AND exam_id::text=$2 ORDER BY position", center, p.ID)
		if err != nil {
			return p, err
		}
		defer rows.Close()
		for rows.Next() {
			var q Question
			var raw []byte
			if err = rows.Scan(&q.ID, &q.Version, &raw); err != nil {
				return p, err
			}
			if err = json.Unmarshal(raw, &q); err != nil {
				return p, err
			}
			p.Questions = append(p.Questions, q)
		}
		e = rows.Err()
	}
	if e != nil {
		return p, e
	}
	for _, q := range p.Questions {
		if q.NeedsMapping {
			p.Warnings = append(p.Warnings, "یک سؤال قدیمی هنوز به درس و مبحث تعریف‌شده متصل نشده است.")
			p.CanPublish = false
		}
		p.Points100 += q.Points100
		if q.Reference != nil && q.Reference.ImageID != "" {
			p.Images++
		}
		if q.ImageID != "" {
			p.Images++
		}
	}
	if p.Audience == 0 {
		p.Warnings = append(p.Warnings, "در حال حاضر هیچ داوطلب فعالی با این تنظیمات اجازهٔ شرکت ندارد.")
	}
	if end.Sub(start) < time.Duration(p.Content.Minutes)*time.Minute {
		p.Warnings = append(p.Warnings, "مدت آزمون از پنجرهٔ دسترسی طولانی‌تر است. پایان پنجره، زمان پاسخ‌گویی را محدود می‌کند.")
	}
	return p, nil
}
func (s Postgres) Read(ctx context.Context, h []byte, center, id string) (Preview, error) {
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return Preview{}, e
	}
	defer tx.Rollback()
	a, e := staff(ctx, tx, h, center)
	if e != nil {
		return Preview{}, e
	}
	p, owner, e := readContent(ctx, tx, center, id, false)
	if e != nil {
		return p, e
	}
	return hydrate(ctx, tx, a, center, p, owner)
}
func (s Postgres) Save(ctx context.Context, h []byte, center, id string, c Command) (Preview, error) {
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return Preview{}, e
	}
	defer tx.Rollback()
	a, e := access.Require(ctx, tx, h, center, "exams.design")
	if e != nil {
		return Preview{}, e
	}
	if _, err := access.Require(ctx, tx, h, center, "questions.view"); errors.Is(err, access.Denied) {
		if _, err = access.Require(ctx, tx, h, center, "questions.design"); err != nil {
			return Preview{}, err
		}
	} else if err != nil {
		return Preview{}, err
	}
	if _, e = tx.ExecContext(ctx, "SELECT pg_advisory_xact_lock(hashtext($1))", center+":"+strconv.FormatInt(a.ID, 10)+":"+c.RequestID); e != nil {
		return Preview{}, e
	}
	encoded, _ := json.Marshal(struct {
		ID      string
		Command Command
	}{id, c})
	fingerprint := sha256.Sum256(encoded)
	var priorHash, priorResponse []byte
	e = tx.QueryRowContext(ctx, "SELECT fingerprint,response FROM exam_commands WHERE center=$1 AND actor_id=$2 AND request_id=$3", center, a.ID, c.RequestID).Scan(&priorHash, &priorResponse)
	if e == nil {
		if string(priorHash) != string(fingerprint[:]) {
			return Preview{}, Conflict
		}
		var p Preview
		e = json.Unmarshal(priorResponse, &p)
		if e != nil {
			return p, e
		}
		if _, _, e = readContent(ctx, tx, center, p.ID, false); e != nil {
			return Preview{}, e
		}
		return p, nil
	}
	if !errors.Is(e, sql.ErrNoRows) {
		return Preview{}, e
	}
	var p Preview
	owner := a.ID
	if id != "" {
		p, owner, e = readContent(ctx, tx, center, id, true)
		if e != nil {
			return p, e
		}
		if owner != a.ID {
			return p, access.Denied
		}
		if p.Revision != c.ExpectedRevision || p.PublishedAt != "" {
			return p, Conflict
		}
	}
	p.Content = c.Content
	if id == "" {
		p.Scoring = Scoring{Version: 1, Method: "full-credit"}
	}
	p.Questions = []Question{}
	p.Warnings = []string{}
	if _, e = audience(ctx, tx, center, c.Content); e != nil {
		return p, e
	}
	// Validate references and the schedule before changing any stored draft.
	p, e = hydrate(ctx, tx, a, center, p, owner)
	if e != nil {
		return p, e
	}
	for _, q := range p.Questions {
		if q.NeedsMapping {
			return p, Unmapped
		}
	}
	raw, _ := json.Marshal(c.Content)
	if id == "" {
		e = tx.QueryRowContext(ctx, "INSERT INTO exams(center,author_id,content) VALUES($1,$2,$3) RETURNING id,revision", center, a.ID, string(raw)).Scan(&p.ID, &p.Revision)
	} else {
		p.Revision++
		_, e = tx.ExecContext(ctx, "UPDATE exams SET content=$3,revision=$4 WHERE center=$1 AND id::text=$2", center, id, string(raw), p.Revision)
	}
	if e != nil {
		return p, e
	}
	response, _ := json.Marshal(p)
	if _, e = tx.ExecContext(ctx, "INSERT INTO exam_commands(center,actor_id,request_id,exam_id,revision,fingerprint,response) VALUES($1,$2,$3,$4,$5,$6,$7)", center, a.ID, c.RequestID, p.ID, p.Revision, fingerprint[:], string(response)); e != nil {
		return p, e
	}
	if _, e = tx.ExecContext(ctx, "INSERT INTO exam_audit(center,exam_id,revision,action,actor_id,content) VALUES($1,$2,$3,'draft',$4,$5)", center, p.ID, p.Revision, a.ID, string(raw)); e != nil {
		return p, e
	}
	return p, tx.Commit()
}
func (s Postgres) Publish(ctx context.Context, h []byte, center, id string, revision int) (Preview, error) {
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return Preview{}, e
	}
	defer tx.Rollback()
	a, e := access.Require(ctx, tx, h, center, "exams.publish")
	if e != nil {
		return Preview{}, e
	}
	p, owner, e := readContent(ctx, tx, center, id, true)
	if e != nil {
		return p, e
	}
	if p.PublishedAt != "" {
		return hydrate(ctx, tx, a, center, p, owner)
	}
	if p.Revision != revision {
		return p, Conflict
	}
	p, e = hydrate(ctx, tx, a, center, p, owner)
	if e != nil {
		return p, e
	}
	for _, q := range p.Questions {
		if q.NeedsMapping {
			return p, Unmapped
		}
	}
	end, e := time.Parse(time.RFC3339, p.ClosesAt)
	if e != nil || !end.After(time.Now()) || p.Audience == 0 {
		return p, Invalid
	}
	for position, q := range p.Content.Questions {
		_, e = tx.ExecContext(ctx, `INSERT INTO exam_questions(center,exam_id,position,question_id,question_version,content,answer_key)
 SELECT $1,$2,$3,question_id,version,content,answer_key FROM question_versions WHERE center=$1 AND question_id::text=$4 AND version=$5`, center, id, position, q.ID, q.Version)
		if e != nil {
			return p, e
		}
	}
	var at time.Time
	e = tx.QueryRowContext(ctx, "UPDATE exams SET published_at=now(),revision=revision+1,opens_at=$3,closes_at=$4,timezone=$5 WHERE center=$1 AND id::text=$2 RETURNING published_at,revision", center, id, p.OpensAt, p.ClosesAt, p.Timezone).Scan(&at, &p.Revision)
	if e != nil {
		return p, e
	}
	raw, _ := json.Marshal(p.Content)
	if _, e = tx.ExecContext(ctx, "INSERT INTO exam_audit(center,exam_id,revision,action,actor_id,content) VALUES($1,$2,$3,'publish',$4,$5)", center, id, p.Revision, a.ID, string(raw)); e != nil {
		return p, e
	}
	p.PublishedAt = at.UTC().Format(time.RFC3339)
	p.CanEdit = false
	p.CanPublish = false
	return p, tx.Commit()
}
