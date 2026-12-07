package sessions

import (
	"context"
	"encoding/json"
	"time"
)

func (s Postgres) List(ctx context.Context, h []byte, c string, q Query) (Page[Draft], error) {
	out := Page[Draft]{Items: []Draft{}, Page: q.Page, PageSize: 20}
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	if _, e = reader(ctx, tx, h, c); e != nil {
		return out, e
	}
	filter := ` FROM calendar_session_drafts d JOIN education_offerings o ON o.center=d.center AND o.id=d.offering_id JOIN education_classes k ON k.center=o.center AND k.id=o.class_id JOIN education_spaces s ON s.center=d.center AND s.id=d.space_id WHERE d.center=$1 AND d.year_id::text=$2 AND d.deleted_at IS NULL AND ($3='' OR strpos(translate(o.title||' '||k.title||' '||s.title||' '||d.note,'يك','یک'),$3)>0) AND ($4='' OR d.session_date=nullif($4,'')::date)`
	if e = tx.QueryRowContext(ctx, "SELECT count(*)"+filter, c, q.YearID, q.Search, q.Date).Scan(&out.Total); e != nil {
		return out, e
	}
	rows, e := tx.QueryContext(ctx, "SELECT d.id"+filter+" ORDER BY d.session_date,d.start_minute,d.id LIMIT 20 OFFSET $5", c, q.YearID, q.Search, q.Date, (q.Page-1)*20)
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
		v, e := load(ctx, tx, c, id, false)
		if e != nil {
			return out, e
		}
		out.Items = append(out.Items, v)
	}
	return out, nil
}
func (s Postgres) Options(ctx context.Context, h []byte, c string, q Query) (Page[Choice], error) {
	out := Page[Choice]{Items: []Choice{}, Page: q.Page, PageSize: 20}
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	if _, e = reader(ctx, tx, h, c); e != nil {
		return out, e
	}
	var source string
	switch q.Kind {
	case "years":
		source = `SELECT y.id,y.title,y.starts_on::text||' — '||y.ends_on::text detail,y.active,y.starts_on::text,y.ends_on::text,c.timezone,''::text preferred_id,''::text preferred_title FROM education_years y JOIN centers c ON c.slug=y.center WHERE y.center=$1 AND y.deleted_at IS NULL AND ($2='' OR y.id::text=$2) AND $3::text IS NOT NULL`
	case "offerings":
		source = `SELECT o.id,o.title,k.title||' · '||p.title detail,o.active,p.starts_on::text,p.ends_on::text,c.timezone,o.preferred_space_id::text preferred_id,s.title preferred_title FROM education_offerings o JOIN centers c ON c.slug=o.center JOIN education_years y ON y.center=o.center AND y.id=o.year_id JOIN education_classes k ON k.center=o.center AND k.id=o.class_id JOIN education_periods p ON p.center=o.center AND p.id=o.period_id JOIN education_spaces s ON s.center=o.center AND s.id=o.preferred_space_id WHERE o.center=$1 AND o.year_id::text=$2 AND o.deleted_at IS NULL AND y.deleted_at IS NULL AND k.deleted_at IS NULL AND p.deleted_at IS NULL AND $3::text IS NOT NULL`
	case "spaces":
		source = `SELECT s.id,s.title,s.location detail,s.active,''::text starts_on,''::text ends_on,c.timezone,''::text preferred_id,''::text preferred_title FROM education_spaces s JOIN centers c ON c.slug=s.center WHERE s.center=$1 AND s.deleted_at IS NULL AND $2::text<>'' AND $3::text IS NOT NULL`
	case "instructors":
		source = `SELECT i.id,a.display_name title,a.username detail,i.deleted_at IS NULL AND m.active AND m.deleted_at IS NULL AND m.role='teacher' active,''::text starts_on,''::text ends_on,c.timezone,''::text preferred_id,''::text preferred_title FROM education_offering_instructors oi JOIN education_instructors i ON i.center=oi.center AND i.id=oi.instructor_id JOIN accounts a ON a.id=i.account_id JOIN memberships m ON m.center=i.center AND m.account_id=i.account_id JOIN centers c ON c.slug=i.center WHERE oi.center=$1 AND oi.year_id::text=$2 AND oi.offering_id::text=$3 AND i.deleted_at IS NULL`
	default:
		return out, Invalid
	}
	filter := ` FROM (` + source + `) x WHERE ($4='' OR strpos(translate(title||' '||detail,'يك','یک'),$4)>0)`
	if e = tx.QueryRowContext(ctx, "SELECT count(*)"+filter, c, q.YearID, q.OfferingID, q.Search).Scan(&out.Total); e != nil {
		return out, e
	}
	rows, e := tx.QueryContext(ctx, "SELECT id,title,detail,active,starts_on,ends_on,timezone,preferred_id,preferred_title"+filter+" ORDER BY title,id LIMIT 20 OFFSET $5", c, q.YearID, q.OfferingID, q.Search, (q.Page-1)*20)
	if e != nil {
		return out, e
	}
	defer rows.Close()
	for rows.Next() {
		var v Choice
		if e = rows.Scan(&v.ID, &v.Title, &v.Detail, &v.Active, &v.StartsOn, &v.EndsOn, &v.Timezone, &v.PreferredSpaceID, &v.PreferredSpaceTitle); e != nil {
			return out, e
		}
		out.Items = append(out.Items, v)
	}
	return out, rows.Err()
}
func (s Postgres) History(ctx context.Context, h []byte, c, id string, p int) (Page[Event], error) {
	out := Page[Event]{Items: []Event{}, Page: p, PageSize: 20}
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	if _, e = reader(ctx, tx, h, c); e != nil {
		return out, e
	}
	var exists bool
	if e = tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT FROM calendar_session_drafts WHERE center=$1 AND id::text=$2)", c, id).Scan(&exists); e != nil {
		return out, e
	}
	if !exists {
		return out, Missing
	}
	source := ` FROM (SELECT e.id,e.actor_id,e.reason,e.before_state,e.after_state,e.created_at,'save' action FROM calendar_session_draft_events e WHERE e.center=$1 AND e.record_id::text=$2 UNION ALL SELECT -d.id,d.actor_id,'' reason,NULL::jsonb,NULL::jsonb,d.created_at,d.action FROM deletion_events d WHERE d.center=$1 AND d.resource='session-drafts' AND d.record_key=$2) x JOIN accounts a ON a.id=x.actor_id `
	if e = tx.QueryRowContext(ctx, "SELECT count(*)"+source, c, id).Scan(&out.Total); e != nil {
		return out, e
	}
	rows, e := tx.QueryContext(ctx, "SELECT x.id,a.display_name,x.reason,x.before_state,x.after_state,x.created_at,x.action"+source+" ORDER BY x.created_at DESC,x.id DESC LIMIT 20 OFFSET $3", c, id, (p-1)*20)
	if e != nil {
		return out, e
	}
	defer rows.Close()
	for rows.Next() {
		var v Event
		var before, after []byte
		var at time.Time
		if e = rows.Scan(&v.ID, &v.Actor, &v.Reason, &before, &after, &at, &v.Action); e != nil {
			return out, e
		}
		if len(before) > 0 {
			if e = json.Unmarshal(before, &v.Before); e != nil {
				return out, e
			}
		}
		if len(after) > 0 {
			if e = json.Unmarshal(after, &v.After); e != nil {
				return out, e
			}
		}
		v.CreatedAt = at.Format(time.RFC3339)
		out.Items = append(out.Items, v)
	}
	return out, rows.Err()
}
