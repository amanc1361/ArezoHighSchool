package sessions

import (
	"arezo/internal/access"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"errors"
	"github.com/lib/pq"
)

type Postgres struct{ DB *sql.DB }

func reader(ctx context.Context, tx *sql.Tx, h []byte, c string) (access.Actor, error) {
	a, e := access.Require(ctx, tx, h, c, "calendar.drafts.view")
	if errors.Is(e, access.Denied) {
		return access.Require(ctx, tx, h, c, "calendar.drafts.manage")
	}
	return a, e
}

const selectDraft = `SELECT d.id,d.revision,d.year_id,d.offering_id,d.space_id,d.session_date::text,d.start_minute,d.end_minute,d.lesson_kind,d.note,d.active,o.title,k.title,s.title FROM calendar_session_drafts d JOIN education_offerings o ON o.center=d.center AND o.id=d.offering_id JOIN education_classes k ON k.center=o.center AND k.id=o.class_id JOIN education_spaces s ON s.center=d.center AND s.id=d.space_id `

func load(ctx context.Context, tx *sql.Tx, c, id string, lock bool) (Draft, error) {
	v := Draft{Input: Input{InstructorIDs: []string{}}, Instructors: []Choice{}}
	suffix := ""
	if lock {
		suffix = " FOR UPDATE OF d"
	}
	e := tx.QueryRowContext(ctx, selectDraft+" WHERE d.center=$1 AND d.id::text=$2 AND d.deleted_at IS NULL"+suffix, c, id).Scan(&v.ID, &v.Revision, &v.YearID, &v.OfferingID, &v.SpaceID, &v.Date, &v.StartMinute, &v.EndMinute, &v.LessonKind, &v.Note, &v.Enabled, &v.OfferingTitle, &v.ClassTitle, &v.SpaceTitle)
	if errors.Is(e, sql.ErrNoRows) {
		return v, Missing
	}
	if e != nil {
		return v, e
	}
	rows, e := tx.QueryContext(ctx, `SELECT i.id,a.display_name,a.username,i.deleted_at IS NULL AND m.active AND m.deleted_at IS NULL AND m.role='teacher' FROM calendar_session_draft_instructors di JOIN education_instructors i ON i.center=di.center AND i.id=di.instructor_id JOIN accounts a ON a.id=i.account_id JOIN memberships m ON m.center=i.center AND m.account_id=i.account_id WHERE di.center=$1 AND di.draft_id::text=$2 ORDER BY a.display_name,i.id`, c, id)
	if e != nil {
		return v, e
	}
	defer rows.Close()
	for rows.Next() {
		var item Choice
		if e = rows.Scan(&item.ID, &item.Title, &item.Detail, &item.Active); e != nil {
			return v, e
		}
		v.InstructorIDs = append(v.InstructorIDs, item.ID)
		v.Instructors = append(v.Instructors, item)
	}
	return v, rows.Err()
}
func (s Postgres) Read(ctx context.Context, h []byte, c, id string) (Detail, error) {
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return Detail{}, e
	}
	defer tx.Rollback()
	if _, e = reader(ctx, tx, h, c); e != nil {
		return Detail{}, e
	}
	d, e := load(ctx, tx, c, id, false)
	if e != nil {
		return Detail{}, e
	}
	r, e := inspect(ctx, tx, c, id, d.Input)
	return Detail{d, r}, e
}
func (s Postgres) Check(ctx context.Context, h []byte, c, id string, v Input) (Report, error) {
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return Report{}, e
	}
	defer tx.Rollback()
	if _, e = reader(ctx, tx, h, c); e != nil {
		return Report{}, e
	}
	if id != "" {
		if _, e = load(ctx, tx, c, id, false); e != nil {
			return Report{}, e
		}
	}
	return inspect(ctx, tx, c, id, v)
}
func (s Postgres) Save(ctx context.Context, h []byte, c, id string, cmd Command) (out Detail, result error) {
	defer func() {
		var p *pq.Error
		if errors.As(result, &p) && (p.Code == "23503" || p.Code == "23514") {
			result = Invalid
		}
	}()
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	a, e := access.Require(ctx, tx, h, c, "calendar.drafts.manage")
	if e != nil {
		return out, e
	}
	if _, e = tx.ExecContext(ctx, "SELECT pg_advisory_xact_lock(hashtext($1))", c+":draft:"+cmd.RequestID); e != nil {
		return out, e
	}
	raw, _ := json.Marshal(struct {
		ID      string
		Command Command
	}{id, cmd})
	hash := sha256.Sum256(raw)
	var prior string
	var fingerprint []byte
	e = tx.QueryRowContext(ctx, "SELECT record_id,fingerprint FROM calendar_session_draft_commands WHERE center=$1 AND actor_id=$2 AND request_id=$3", c, a.ID, cmd.RequestID).Scan(&prior, &fingerprint)
	if e == nil {
		if string(fingerprint) != string(hash[:]) {
			return out, Conflict
		}
		d, e := load(ctx, tx, c, prior, false)
		if e != nil {
			return out, e
		}
		r, e := inspect(ctx, tx, c, prior, d.Input)
		return Detail{d, r}, e
	}
	if !errors.Is(e, sql.ErrNoRows) {
		return out, e
	}
	var before *Draft
	if id != "" {
		v, e := load(ctx, tx, c, id, true)
		if e != nil {
			return out, e
		}
		if v.Revision != cmd.ExpectedRevision || v.YearID != cmd.Value.YearID {
			return out, Conflict
		}
		before = &v
	}
	v := cmd.Value
	// Persist only same-center, live educational references; feasibility blockers do
	// not prevent working on a draft. They must be resolved before future publication.
	var ok bool
	e = tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT FROM education_offerings o JOIN education_years y ON y.center=o.center AND y.id=o.year_id JOIN education_spaces s ON s.center=o.center WHERE o.center=$1 AND o.id::text=$2 AND o.year_id::text=$3 AND s.id::text=$4 AND o.deleted_at IS NULL AND y.deleted_at IS NULL AND s.deleted_at IS NULL)`, c, v.OfferingID, v.YearID, v.SpaceID).Scan(&ok)
	if e != nil {
		return out, e
	}
	if !ok {
		return out, Invalid
	}
	var n int
	e = tx.QueryRowContext(ctx, "SELECT count(*) FROM education_instructors WHERE center=$1 AND year_id::text=$2 AND id::text=ANY($3::text[]) AND deleted_at IS NULL", c, v.YearID, pq.Array(v.InstructorIDs)).Scan(&n)
	if e != nil {
		return out, e
	}
	if n != len(v.InstructorIDs) {
		return out, Invalid
	}
	if id == "" {
		e = tx.QueryRowContext(ctx, `INSERT INTO calendar_session_drafts(center,year_id,offering_id,space_id,session_date,start_minute,end_minute,lesson_kind,note,active) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`, c, v.YearID, v.OfferingID, v.SpaceID, v.Date, v.StartMinute, v.EndMinute, v.LessonKind, v.Note, v.Enabled).Scan(&id)
	} else {
		_, e = tx.ExecContext(ctx, `UPDATE calendar_session_drafts SET offering_id=$3,space_id=$4,session_date=$5,start_minute=$6,end_minute=$7,lesson_kind=$8,note=$9,active=$10,revision=revision+1 WHERE center=$1 AND id::text=$2`, c, id, v.OfferingID, v.SpaceID, v.Date, v.StartMinute, v.EndMinute, v.LessonKind, v.Note, v.Enabled)
	}
	if e != nil {
		return out, e
	}
	if _, e = tx.ExecContext(ctx, "DELETE FROM calendar_session_draft_instructors WHERE center=$1 AND draft_id::text=$2", c, id); e != nil {
		return out, e
	}
	for _, teacher := range v.InstructorIDs {
		if _, e = tx.ExecContext(ctx, "INSERT INTO calendar_session_draft_instructors VALUES($1,$2,$3)", c, id, teacher); e != nil {
			return out, e
		}
	}
	d, e := load(ctx, tx, c, id, false)
	if e != nil {
		return out, e
	}
	old, _ := json.Marshal(before)
	next, _ := json.Marshal(d)
	if _, e = tx.ExecContext(ctx, "INSERT INTO calendar_session_draft_events(center,record_id,actor_id,reason,before_state,after_state) VALUES($1,$2,$3,$4,$5,$6)", c, id, a.ID, cmd.Reason, string(old), string(next)); e != nil {
		return out, e
	}
	if _, e = tx.ExecContext(ctx, "INSERT INTO calendar_session_draft_commands VALUES($1,$2,$3,$4,$5)", c, a.ID, cmd.RequestID, hash[:], id); e != nil {
		return out, e
	}
	report, e := inspect(ctx, tx, c, id, v)
	if e != nil {
		return out, e
	}
	return Detail{d, report}, tx.Commit()
}
