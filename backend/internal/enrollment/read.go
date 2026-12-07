package enrollment

import (
	"context"
	"database/sql"
	"encoding/json"
	"time"
)

const profileColumns = `e.id,e.year_id,a.username,a.display_name,e.track_id,t.title,e.grade_id,g.title,e.starts_on::text,e.ends_on::text,e.note,e.revision`
const profileTables = ` FROM student_enrollments e JOIN accounts a ON a.id=e.account_id JOIN education_catalog t ON t.center=e.center AND t.id=e.track_id JOIN education_catalog g ON g.center=e.center AND g.id=e.grade_id `

type scanner interface{ Scan(...any) error }

func scanProfile(s scanner) (Profile, error) {
	v := Profile{Classes: []ClassMembership{}, Units: []Unit{}}
	e := s.Scan(&v.ID, &v.YearID, &v.Username, &v.Name, &v.TrackID, &v.TrackTitle, &v.GradeID, &v.GradeTitle, &v.StartsOn, &v.EndsOn, &v.Note, &v.Revision)
	return v, mapError(e)
}
func load(ctx context.Context, tx *sql.Tx, c, id string, lock bool) (Profile, error) {
	suffix := ""
	if lock {
		suffix = " FOR UPDATE OF e"
	}
	v, e := scanProfile(tx.QueryRowContext(ctx, "SELECT "+profileColumns+profileTables+" WHERE e.center=$1 AND e.id::text=$2 AND e.deleted_at IS NULL"+suffix, c, id))
	if e != nil {
		return v, e
	}
	rows, e := tx.QueryContext(ctx, "SELECT m.id,m.class_id,k.title,m.starts_on::text,m.ends_on::text,m.revision FROM student_class_memberships m JOIN education_classes k ON k.center=m.center AND k.id=m.class_id WHERE m.center=$1 AND m.enrollment_id=$2 AND m.deleted_at IS NULL ORDER BY m.starts_on,m.id", c, id)
	if e != nil {
		return v, e
	}
	for rows.Next() {
		var x ClassMembership
		if e = rows.Scan(&x.ID, &x.ClassID, &x.Title, &x.StartsOn, &x.EndsOn, &x.Revision); e != nil {
			rows.Close()
			return v, e
		}
		v.Classes = append(v.Classes, x)
	}
	e = rows.Err()
	rows.Close()
	if e != nil {
		return v, e
	}
	rows, e = tx.QueryContext(ctx, "SELECT u.id,u.offering_id,u.membership_id,o.title,u.starts_on::text,u.ends_on::text,u.revision FROM student_unit_selections u JOIN education_offerings o ON o.center=u.center AND o.id=u.offering_id WHERE u.center=$1 AND u.enrollment_id=$2 AND u.deleted_at IS NULL ORDER BY u.starts_on,o.title,u.id", c, id)
	if e != nil {
		return v, e
	}
	defer rows.Close()
	for rows.Next() {
		var x Unit
		if e = rows.Scan(&x.ID, &x.OfferingID, &x.MembershipID, &x.Title, &x.StartsOn, &x.EndsOn, &x.Revision); e != nil {
			return v, e
		}
		v.Units = append(v.Units, x)
	}
	return v, rows.Err()
}
func (s Postgres) Read(ctx context.Context, h []byte, c, id string) (Profile, error) {
	tx, e := s.DB.BeginTx(ctx, &sql.TxOptions{Isolation: sql.LevelRepeatableRead})
	if e != nil {
		return Profile{}, e
	}
	defer tx.Rollback()
	if _, e = readActor(ctx, tx, h, c); e != nil {
		return Profile{}, e
	}
	return load(ctx, tx, c, id, false)
}
func (s Postgres) List(ctx context.Context, h []byte, c string, q Query) (Page[Profile], error) {
	out := Page[Profile]{Items: []Profile{}, Page: q.Page, PageSize: 20}
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	if _, e = readActor(ctx, tx, h, c); e != nil {
		return out, e
	}
	filter := profileTables + ` WHERE e.center=$1 AND e.year_id::text=$2 AND e.deleted_at IS NULL AND ($3='' OR strpos(translate(a.display_name||' '||a.username||' '||coalesce(a.mobile,''),'يك','یک'),$3)>0)`
	if e = tx.QueryRowContext(ctx, "SELECT count(*)"+filter, c, q.YearID, q.Search).Scan(&out.Total); e != nil {
		return out, e
	}
	rows, e := tx.QueryContext(ctx, "SELECT "+profileColumns+filter+" ORDER BY a.display_name,e.id LIMIT 20 OFFSET $4", c, q.YearID, q.Search, (q.Page-1)*20)
	if e != nil {
		return out, e
	}
	defer rows.Close()
	for rows.Next() {
		v, e := scanProfile(rows)
		if e != nil {
			return out, e
		}
		out.Items = append(out.Items, v)
	}
	return out, rows.Err()
}
func (s Postgres) History(ctx context.Context, h []byte, c, id string, page int) (Page[Event], error) {
	out := Page[Event]{Items: []Event{}, Page: page, PageSize: 20}
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	if _, e = readActor(ctx, tx, h, c); e != nil {
		return out, e
	}
	if _, e = load(ctx, tx, c, id, false); e != nil {
		return out, e
	}
	const source = ` FROM (SELECT ev.id,ev.action,ev.actor_id,ev.created_at,ev.payload FROM enrollment_events ev WHERE ev.center=$1 AND ev.enrollment_id::text=$2
 UNION ALL SELECT -d.id,d.action||':'||d.resource,d.actor_id,d.created_at,jsonb_build_object('title',d.title) FROM deletion_events d WHERE d.center=$1 AND ((d.resource='enrollments' AND d.record_key=$2) OR (d.resource='class-memberships' AND d.record_key IN(SELECT id::text FROM student_class_memberships WHERE center=$1 AND enrollment_id::text=$2)) OR (d.resource='unit-selections' AND d.record_key IN(SELECT id::text FROM student_unit_selections WHERE center=$1 AND enrollment_id::text=$2)))) ev JOIN accounts a ON a.id=ev.actor_id `
	if e = tx.QueryRowContext(ctx, "SELECT count(*)"+source, c, id).Scan(&out.Total); e != nil {
		return out, e
	}
	rows, e := tx.QueryContext(ctx, "SELECT ev.id,ev.action,a.display_name,ev.created_at,ev.payload"+source+" ORDER BY ev.created_at DESC,ev.id DESC LIMIT 20 OFFSET $3", c, id, (page-1)*20)
	if e != nil {
		return out, e
	}
	defer rows.Close()
	for rows.Next() {
		var v Event
		var raw []byte
		var at time.Time
		if e = rows.Scan(&v.ID, &v.Action, &v.Actor, &at, &raw); e != nil {
			return out, e
		}
		v.CreatedAt = at.UTC().Format(time.RFC3339)
		if e = json.Unmarshal(raw, &v.Payload); e != nil {
			return out, e
		}
		out.Items = append(out.Items, v)
	}
	return out, rows.Err()
}
