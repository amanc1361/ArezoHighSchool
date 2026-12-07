package weekly

import (
	"arezo/internal/access"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"errors"
	"time"
)

func publicationReader(ctx context.Context, tx *sql.Tx, h []byte, c string) (access.Actor, error) {
	for _, permission := range []string{"calendar.publications.view", "calendar.publications.publish", "calendar.publications.withdraw", "calendar.changes.view", "calendar.changes.manage"} {
		a, e := access.Require(ctx, tx, h, c, permission)
		if e == nil || !errors.Is(e, access.Denied) {
			return a, e
		}
	}
	return access.Actor{}, access.Denied
}
func (s Postgres) Withdraw(ctx context.Context, h []byte, c, id string, cmd WithdrawCommand) (out Publication, result error) {
	defer func() { result = publicationError(result) }()
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	if _, e = tx.ExecContext(ctx, "SELECT pg_advisory_xact_lock(hashtext($1))", c+":calendar:publication"); e != nil {
		return out, e
	}
	actor, e := access.Require(ctx, tx, h, c, "calendar.publications.withdraw")
	if e != nil {
		return out, e
	}
	raw, _ := json.Marshal(struct {
		ID, Action string
		Command    WithdrawCommand
	}{id, "withdraw", cmd})
	hash := sha256.Sum256(raw)
	var prior string
	var oldHash []byte
	e = tx.QueryRowContext(ctx, "SELECT publication_id,fingerprint FROM calendar_publication_commands WHERE center=$1 AND actor_id=$2 AND request_id=$3", c, actor.ID, cmd.RequestID).Scan(&prior, &oldHash)
	if e == nil {
		if string(oldHash) != string(hash[:]) {
			return out, Conflict
		}
		return publicationByID(ctx, tx, c, prior)
	}
	if e != sql.ErrNoRows {
		return out, e
	}
	out, e = publicationByID(ctx, tx, c, id)
	if e != nil {
		return out, e
	}
	if out.Revision != cmd.ExpectedRevision || out.Status != "published" {
		return out, Conflict
	}
	if _, e = tx.ExecContext(ctx, `UPDATE calendar_published_sessions SET state='cancelled' WHERE center=$1 AND publication_id::text=$2 AND state='scheduled' AND starts_at>now()`, c, id); e != nil {
		return out, e
	}
	if _, e = tx.ExecContext(ctx, `UPDATE calendar_reservations r SET released_at=now() FROM calendar_published_sessions s WHERE r.center=s.center AND r.session_id=s.id AND s.center=$1 AND s.publication_id::text=$2 AND s.state='cancelled' AND r.released_at IS NULL`, c, id); e != nil {
		return out, e
	}
	if _, e = tx.ExecContext(ctx, "UPDATE calendar_publications SET status='withdrawn',revision=revision+1 WHERE center=$1 AND id::text=$2", c, id); e != nil {
		return out, e
	}
	if _, e = tx.ExecContext(ctx, "INSERT INTO calendar_publication_commands VALUES($1,$2,$3,$4,$5)", c, actor.ID, cmd.RequestID, hash[:], id); e != nil {
		return out, e
	}
	if _, e = tx.ExecContext(ctx, "INSERT INTO calendar_publication_events(center,publication_id,actor_id,action,reason,revision) VALUES($1,$2,$3,'withdraw',$4,$5)", c, id, actor.ID, cmd.Reason, out.Revision+1); e != nil {
		return out, e
	}
	out, e = publicationByID(ctx, tx, c, id)
	if e != nil {
		return out, e
	}
	return out, tx.Commit()
}
func (s Postgres) Publications(ctx context.Context, h []byte, c, plan string, p int) (Page[Publication], error) {
	out := Page[Publication]{Items: []Publication{}, Page: p, PageSize: 20}
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	if _, e = publicationReader(ctx, tx, h, c); e != nil {
		return out, e
	}
	if e = tx.QueryRowContext(ctx, "SELECT count(*) FROM calendar_publications WHERE center=$1 AND plan_id::text=$2", c, plan).Scan(&out.Total); e != nil {
		return out, e
	}
	rows, e := tx.QueryContext(ctx, "SELECT id FROM calendar_publications WHERE center=$1 AND plan_id::text=$2 ORDER BY published_at DESC,id LIMIT 20 OFFSET $3", c, plan, (p-1)*20)
	if e != nil {
		return out, e
	}
	ids := []string{}
	for rows.Next() {
		var id string
		if e = rows.Scan(&id); e != nil {
			rows.Close()
			return out, e
		}
		ids = append(ids, id)
	}
	e = rows.Err()
	rows.Close()
	if e != nil {
		return out, e
	}
	for _, id := range ids {
		v, e := publicationByID(ctx, tx, c, id)
		if e != nil {
			return out, e
		}
		out.Items = append(out.Items, v)
	}
	return out, nil
}
func scanPublished(rows *sql.Rows) ([]PublishedSession, error) {
	out := []PublishedSession{}
	for rows.Next() {
		var v PublishedSession
		var raw []byte
		if e := rows.Scan(&v.ID, &v.PublicationID, &v.Date, &v.StartMinute, &v.EndMinute, &v.TeachingMinutes, &v.State, &raw, &v.ChangeKind); e != nil {
			return out, e
		}
		if e := json.Unmarshal(raw, &v.Snapshot); e != nil {
			return out, e
		}
		out = append(out, v)
	}
	return out, rows.Err()
}

const publishedColumns = `s.id,s.publication_id,s.session_date::text,s.start_minute,s.end_minute,s.teaching_minutes,s.state,s.snapshot,COALESCE((SELECT ch.action FROM calendar_session_changes ch WHERE ch.center=s.center AND ch.replacement_id=s.id),'')`

func (s Postgres) Published(ctx context.Context, h []byte, c, id string, p int) (PublicationDetail, error) {
	out := PublicationDetail{Sessions: Page[PublishedSession]{Items: []PublishedSession{}, Page: p, PageSize: 40}, Events: []PublicationEvent{}}
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	if _, e = publicationReader(ctx, tx, h, c); e != nil {
		return out, e
	}
	out.Publication, e = publicationByID(ctx, tx, c, id)
	if e != nil {
		return out, e
	}
	if e = tx.QueryRowContext(ctx, "SELECT count(*) FROM calendar_published_sessions WHERE center=$1 AND publication_id::text=$2", c, id).Scan(&out.Sessions.Total); e != nil {
		return out, e
	}
	rows, e := tx.QueryContext(ctx, "SELECT "+publishedColumns+" FROM calendar_published_sessions s WHERE s.center=$1 AND s.publication_id::text=$2 ORDER BY s.session_date,s.start_minute,s.id LIMIT 40 OFFSET $3", c, id, (p-1)*40)
	if e != nil {
		return out, e
	}
	out.Sessions.Items, e = scanPublished(rows)
	rows.Close()
	if e != nil {
		return out, e
	}
	rows, e = tx.QueryContext(ctx, `SELECT e.id,a.display_name,e.action,e.reason,e.created_at FROM calendar_publication_events e JOIN accounts a ON a.id=e.actor_id WHERE e.center=$1 AND e.publication_id::text=$2 ORDER BY e.id DESC LIMIT 50`, c, id)
	if e != nil {
		return out, e
	}
	defer rows.Close()
	for rows.Next() {
		var v PublicationEvent
		var at time.Time
		if e = rows.Scan(&v.ID, &v.Actor, &v.Action, &v.Reason, &at); e != nil {
			return out, e
		}
		v.CreatedAt = at.Format(time.RFC3339)
		out.Events = append(out.Events, v)
	}
	return out, rows.Err()
}
func (s Postgres) Agenda(ctx context.Context, h []byte, c, start, end string, p int) (Page[PublishedSession], error) {
	out := Page[PublishedSession]{Items: []PublishedSession{}, Page: p, PageSize: 40}
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	actor, e := access.Require(ctx, tx, h, c, "calendar.publications.mine")
	if e != nil {
		return out, e
	}
	filter := ` FROM calendar_published_sessions s WHERE s.center=$1 AND s.session_date BETWEEN $2::date AND $3::date AND (EXISTS(SELECT FROM calendar_published_instructors i WHERE i.center=s.center AND i.session_id=s.id AND i.account_id=$4) OR EXISTS(SELECT FROM calendar_published_students u WHERE u.center=s.center AND u.session_id=s.id AND u.account_id=$4))`
	if e = tx.QueryRowContext(ctx, "SELECT count(*)"+filter, c, start, end, actor.ID).Scan(&out.Total); e != nil {
		return out, e
	}
	rows, e := tx.QueryContext(ctx, "SELECT "+publishedColumns+filter+" ORDER BY s.session_date,s.start_minute,s.id LIMIT 40 OFFSET $5", c, start, end, actor.ID, (p-1)*40)
	if e != nil {
		return out, e
	}
	defer rows.Close()
	out.Items, e = scanPublished(rows)
	return out, e
}

func (s Postgres) PublicationContext(ctx context.Context, h []byte, c string) (PublicationContext, error) {
	out := PublicationContext{}
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	if _, e = publicationReader(ctx, tx, h, c); errors.Is(e, access.Denied) {
		_, e = access.Require(ctx, tx, h, c, "calendar.publications.mine")
	}
	if e != nil {
		return out, e
	}
	if e = tx.QueryRowContext(ctx, "SELECT timezone FROM centers WHERE slug=$1", c).Scan(&out.Timezone); e != nil {
		return out, e
	}
	loc, e := time.LoadLocation(out.Timezone)
	if e != nil {
		return out, e
	}
	out.Today = time.Now().In(loc).Format("2006-01-02")
	return out, nil
}
