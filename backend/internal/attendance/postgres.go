package attendance

import (
	"arezo/internal/access"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"time"
)

type Postgres struct {
	DB  *sql.DB
	Now func() time.Time
}

func (s Postgres) now() time.Time {
	if s.Now != nil {
		return s.Now()
	}
	return time.Now()
}

type actor struct {
	access.Actor
	all, manage, reopen, canAssigned bool
}

func authorize(ctx context.Context, tx *sql.Tx, h []byte, c string) (actor, error) {
	out := actor{}
	for _, code := range []string{"attendance.view", "attendance.manage", "attendance.reopen", "attendance.record"} {
		a, e := access.Require(ctx, tx, h, c, code)
		if e != nil {
			if errors.Is(e, access.Denied) {
				continue
			}
			return out, e
		}
		out.Actor = a
		switch code {
		case "attendance.view":
			out.all = true
		case "attendance.manage":
			out.all = true
			out.manage = true
		case "attendance.reopen":
			out.all = true
			out.reopen = true
		case "attendance.record":
			out.canAssigned = true
		}
	}
	if out.ID == 0 {
		return out, access.Denied
	}
	return out, nil
}

const visible = `($3::boolean OR EXISTS(SELECT FROM calendar_published_instructors i WHERE i.center=s.center AND i.session_id=s.id AND i.account_id=$4))`
const columns = `s.id,s.session_date::text,s.start_minute,s.end_minute,s.snapshot->>'offeringTitle',s.snapshot->>'classTitle',s.snapshot->'instructorTitles',s.state,COALESCE(r.revision,0),COALESCE(r.state,'draft'),COALESCE(r.outcome,''),(SELECT count(*) FROM calendar_published_students p WHERE p.center=s.center AND p.session_id=s.id),(SELECT count(*) FROM attendance_marks m WHERE m.center=s.center AND m.session_id=s.id AND m.status<>'unmarked'),s.starts_at,s.ends_at,(SELECT timezone FROM calendar_publications pub WHERE pub.center=s.center AND pub.id=s.publication_id),EXISTS(SELECT FROM calendar_published_instructors i WHERE i.center=s.center AND i.session_id=s.id AND i.account_id=$4 AND (r.lead_id IS NULL OR r.lead_id=i.instructor_id)),EXISTS(SELECT FROM calendar_session_changes ch WHERE ch.center=s.center AND ch.source_id=s.id AND ch.replacement_id IS NOT NULL),
 COALESCE(r.lead_id::text,''), COALESCE((SELECT t.display_name FROM calendar_published_instructors i JOIN accounts t ON t.id=i.account_id WHERE i.center=s.center AND i.session_id=s.id AND i.instructor_id=r.lead_id),'')`

type scanner interface{ Scan(...any) error }

func scanSession(row scanner, a actor, now time.Time) (Session, error) {
	var v Session
	var raw []byte
	var start, end time.Time
	var linked bool
	e := row.Scan(&v.ID, &v.Date, &v.StartMinute, &v.EndMinute, &v.Title, &v.ClassTitle, &raw, &v.State, &v.Revision, &v.RegisterState, &v.Outcome, &v.Students, &v.Marked, &start, &end, &v.Timezone, &v.assignedForWrite, &linked, &v.LeadID, &v.LeadName)
	if e != nil {
		return v, e
	}
	if e = json.Unmarshal(raw, &v.Teachers); e != nil {
		return v, e
	}
	// An assigned grant is checked independently of broad read-only access.
	allowed := a.manage || v.assignedForWrite && a.canAssigned
	v.CanRecord = allowed && v.State == "scheduled" && v.RegisterState == "draft" && !now.Before(start)
	v.CanAssign = a.manage && v.CanRecord
	v.CanFinalize = v.CanRecord && !now.Before(end)
	v.CanReopen = a.reopen && !linked && v.State == "scheduled" && v.RegisterState == "finalized"
	return v, nil
}

func (s Postgres) Context(ctx context.Context, h []byte, c string) (Context, error) {
	out := Context{}
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	if _, e = authorize(ctx, tx, h, c); e != nil {
		return out, e
	}
	e = tx.QueryRowContext(ctx, "SELECT timezone,to_char(now() AT TIME ZONE timezone,'YYYY-MM-DD') FROM centers WHERE slug=$1", c).Scan(&out.Timezone, &out.Today)
	return out, e
}
func (s Postgres) List(ctx context.Context, h []byte, c string, q Query) (Page[Session], error) {
	out := Page[Session]{Items: []Session{}, Page: q.Page, PageSize: 20}
	tx, e := s.DB.BeginTx(ctx, &sql.TxOptions{Isolation: sql.LevelRepeatableRead})
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	a, e := authorize(ctx, tx, h, c)
	if e != nil {
		return out, e
	}
	where := `s.center=$1 AND s.session_date BETWEEN $2::date AND $5::date AND ` + visible + ` AND ($6='' OR s.snapshot->>'offeringTitle' ILIKE '%'||$6||'%' OR s.snapshot->>'classTitle' ILIKE '%'||$6||'%')`
	args := []any{c, q.StartsOn, a.all, a.ID, q.EndsOn, q.Search}
	if e = tx.QueryRowContext(ctx, "SELECT count(*) FROM calendar_published_sessions s WHERE "+where, args...).Scan(&out.Total); e != nil {
		return out, e
	}
	rows, e := tx.QueryContext(ctx, "SELECT "+columns+" FROM calendar_published_sessions s LEFT JOIN attendance_registers r ON r.center=s.center AND r.session_id=s.id WHERE "+where+" ORDER BY s.session_date DESC,s.start_minute,s.id LIMIT 20 OFFSET $7", append(args, (q.Page-1)*20)...)
	if e != nil {
		return out, e
	}
	defer rows.Close()
	for rows.Next() {
		v, e := scanSession(rows, a, s.now())
		if e != nil {
			return out, e
		}
		out.Items = append(out.Items, v)
	}
	return out, rows.Err()
}
func readSession(ctx context.Context, tx *sql.Tx, c, id string, a actor, now time.Time) (Session, error) {
	v, e := scanSession(tx.QueryRowContext(ctx, "SELECT "+columns+" FROM calendar_published_sessions s LEFT JOIN attendance_registers r ON r.center=s.center AND r.session_id=s.id WHERE s.center=$1 AND s.id::text=$2 AND "+visible, c, id, a.all, a.ID), a, now)
	if errors.Is(e, sql.ErrNoRows) {
		return v, Missing
	}
	return v, e
}
func (s Postgres) Detail(ctx context.Context, h []byte, c, id, q string, p, ep int) (Detail, error) {
	out := Detail{Students: Page[Student]{Items: []Student{}, Page: p, PageSize: 30}, Events: Page[Event]{Items: []Event{}, Page: ep, PageSize: 10}}
	tx, e := s.DB.BeginTx(ctx, &sql.TxOptions{Isolation: sql.LevelRepeatableRead})
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	a, e := authorize(ctx, tx, h, c)
	if e != nil {
		return out, e
	}
	if out.Session, e = readSession(ctx, tx, c, id, a, s.now()); e != nil {
		return out, e
	}
	out.Instructors = []Instructor{}
	if out.Session.CanAssign {
		var raw []byte
		e = tx.QueryRowContext(ctx, `SELECT COALESCE(jsonb_agg(jsonb_build_object('id',i.instructor_id,'name',t.display_name) ORDER BY t.display_name,i.instructor_id),'[]')
 FROM calendar_published_instructors i JOIN accounts t ON t.id=i.account_id
 WHERE i.center=$1 AND i.session_id=$2 AND EXISTS(SELECT FROM effective_permissions p WHERE p.center=i.center AND p.account_id=i.account_id AND p.code='attendance.record')`, c, id).Scan(&raw)
		if e != nil {
			return out, e
		}
		if e = json.Unmarshal(raw, &out.Instructors); e != nil {
			return out, e
		}
	}
	if out.Notice, e = readNotice(ctx, tx, c, id, out.Session.Revision); e != nil {
		return out, e
	}
	source := ` FROM calendar_published_students p JOIN accounts a ON a.id=p.account_id LEFT JOIN attendance_marks m ON m.center=p.center AND m.session_id=p.session_id AND m.account_id=p.account_id WHERE p.center=$1 AND p.session_id::text=$2 AND ($3='' OR COALESCE(m.student_name,a.display_name) ILIKE '%'||$3||'%' OR a.username ILIKE '%'||$3||'%')`
	if e = tx.QueryRowContext(ctx, "SELECT count(*)"+source, c, id, q).Scan(&out.Students.Total); e != nil {
		return out, e
	}
	rows, e := tx.QueryContext(ctx, `SELECT p.account_id,COALESCE(m.student_name,a.display_name),COALESCE(m.status,'unmarked'),COALESCE(m.late_minutes,0),COALESCE(m.note,'')`+source+` ORDER BY COALESCE(m.student_name,a.display_name),p.account_id LIMIT 30 OFFSET $4`, c, id, q, (p-1)*30)
	if e != nil {
		return out, e
	}
	for rows.Next() {
		var v Student
		if e = rows.Scan(&v.AccountID, &v.Name, &v.Status, &v.LateMinutes, &v.Note); e != nil {
			rows.Close()
			return out, e
		}
		out.Students.Items = append(out.Students.Items, v)
	}
	e = rows.Err()
	rows.Close()
	if e != nil {
		return out, e
	}
	if e = tx.QueryRowContext(ctx, "SELECT count(*) FROM attendance_events WHERE center=$1 AND session_id::text=$2", c, id).Scan(&out.Events.Total); e != nil {
		return out, e
	}
	rows, e = tx.QueryContext(ctx, `SELECT e.id,a.display_name,e.action,e.reason,e.revision,e.created_at,e.changes FROM attendance_events e JOIN accounts a ON a.id=e.actor_id WHERE e.center=$1 AND e.session_id::text=$2 ORDER BY e.id DESC LIMIT 10 OFFSET $3`, c, id, (ep-1)*10)
	if e != nil {
		return out, e
	}
	defer rows.Close()
	for rows.Next() {
		var v Event
		var at time.Time
		var changes []byte
		if e = rows.Scan(&v.ID, &v.Actor, &v.Action, &v.Reason, &v.Revision, &at, &changes); e != nil {
			return out, e
		}
		if e = json.Unmarshal(changes, &v.Changes); e != nil {
			return out, e
		}
		v.CreatedAt = at.Format(time.RFC3339)
		out.Events.Items = append(out.Events.Items, v)
	}
	return out, rows.Err()
}

// Report only the event for this revision, without recipients, phone numbers or message bodies.
func readNotice(ctx context.Context, tx *sql.Tx, c, id string, revision int) (*Notice, error) {
	if revision == 0 {
		return nil, nil
	}
	var raw []byte
	err := tx.QueryRowContext(ctx, `SELECT jsonb_build_object(
 'kind',o.kind,'captured',e.id IS NOT NULL,'expanded',coalesce(e.expanded,false),
 'channels',coalesce(e.config->'channels','[]'),
 'counts',coalesce((SELECT jsonb_agg(x ORDER BY x.channel,x.state)
  FROM (SELECT d.channel,d.state,count(*) AS count FROM notification_deliveries d
  WHERE d.event_id=e.id GROUP BY d.channel,d.state) x),'[]'))
 FROM attendance_notification_outbox o LEFT JOIN notification_events e
 ON e.center=o.center AND e.kind=o.kind AND e.source_key=o.source_event_id::text AND e.entity_id=o.session_id
 WHERE o.center=$1 AND o.session_id=$2 AND o.revision=$3`, c, id, revision).Scan(&raw)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var n Notice
	err = json.Unmarshal(raw, &n)
	return &n, err
}
