package guardians

import (
	"context"
	"encoding/json"
	"time"
)

func (s Postgres) Settings(ctx context.Context, h []byte, c string) (Settings, error) {
	out := Settings{Kinds: []Kind{}}
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	if _, e = readActor(ctx, tx, h, c); e != nil {
		return out, e
	}
	if e = tx.QueryRowContext(ctx, "SELECT timezone,(now() AT TIME ZONE timezone)::date::text FROM centers WHERE slug=$1", c).Scan(&out.Timezone, &out.Today); e != nil {
		return out, e
	}
	rows, e := tx.QueryContext(ctx, "SELECT code,title FROM guardian_relationship_kinds ORDER BY title")
	if e != nil {
		return out, e
	}
	defer rows.Close()
	for rows.Next() {
		var v Kind
		if e = rows.Scan(&v.Code, &v.Title); e != nil {
			return out, e
		}
		out.Kinds = append(out.Kinds, v)
	}
	return out, rows.Err()
}
func (s Postgres) Options(ctx context.Context, h []byte, c string, q Query) (Page[Choice], error) {
	out := Page[Choice]{Items: []Choice{}, Page: q.Page, PageSize: 20}
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	if _, e = readActor(ctx, tx, h, c); e != nil {
		return out, e
	}
	filter := ` FROM accounts a JOIN memberships m ON m.account_id=a.id JOIN roles r ON r.code=m.role WHERE m.center=$1 AND m.active AND m.deleted_at IS NULL AND r.deleted_at IS NULL AND ($2='' OR strpos(translate(a.display_name||' '||a.username||' '||coalesce(a.mobile,''),'يك','یک'),$2)>0) AND ($3<>'students' OR m.role='student') AND ($4='' OR a.username=$4)`
	if e = tx.QueryRowContext(ctx, "SELECT count(*)"+filter, c, q.Search, q.Kind, q.Student).Scan(&out.Total); e != nil {
		return out, e
	}
	rows, e := tx.QueryContext(ctx, "SELECT a.username,a.display_name,r.title||' · '||a.username,true"+filter+" ORDER BY a.display_name,a.id LIMIT 20 OFFSET $5", c, q.Search, q.Kind, q.Student, (q.Page-1)*20)
	if e != nil {
		return out, e
	}
	defer rows.Close()
	for rows.Next() {
		var v Choice
		if e = rows.Scan(&v.ID, &v.Title, &v.Detail, &v.Active); e != nil {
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
	const source = ` FROM (SELECT ev.id,'save' action,ev.actor_id,ev.reason,ev.created_at,ev.before_state,ev.after_state FROM guardian_events ev WHERE ev.center=$1 AND ev.link_id::text=$2 UNION ALL SELECT -d.id,d.action,d.actor_id,'' reason,d.created_at,NULL::jsonb,NULL::jsonb FROM deletion_events d WHERE d.center=$1 AND d.resource='guardian-links' AND d.record_key=$2) ev JOIN accounts a ON a.id=ev.actor_id `
	if e = tx.QueryRowContext(ctx, "SELECT count(*)"+source, c, id).Scan(&out.Total); e != nil {
		return out, e
	}
	rows, e := tx.QueryContext(ctx, "SELECT ev.id,ev.action,a.display_name,ev.reason,ev.created_at,ev.before_state,ev.after_state"+source+" ORDER BY ev.created_at DESC,ev.id DESC LIMIT 20 OFFSET $3", c, id, (page-1)*20)
	if e != nil {
		return out, e
	}
	defer rows.Close()
	for rows.Next() {
		var v Event
		var before, after []byte
		var at time.Time
		if e = rows.Scan(&v.ID, &v.Action, &v.Actor, &v.Reason, &at, &before, &after); e != nil {
			return out, e
		}
		v.CreatedAt = at.UTC().Format(time.RFC3339)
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
		out.Items = append(out.Items, v)
	}
	return out, rows.Err()
}
