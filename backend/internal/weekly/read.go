package weekly

import (
	"context"
	"encoding/json"
	"time"
)

func (s Postgres) List(ctx context.Context, h []byte, c string, q Query) (Page[Record], error) {
	out := Page[Record]{Items: []Record{}, Page: q.Page, PageSize: 20}
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	if _, e = reader(ctx, tx, h, c); e != nil {
		return out, e
	}
	filter := ` FROM calendar_weekly_plans WHERE center=$1 AND year_id::text=$2 AND deleted_at IS NULL AND ($3='' OR strpos(translate(title,'يك','یک'),$3)>0)`
	if e = tx.QueryRowContext(ctx, "SELECT count(*)"+filter, c, q.YearID, q.Search).Scan(&out.Total); e != nil {
		return out, e
	}
	rows, e := tx.QueryContext(ctx, "SELECT id"+filter+" ORDER BY title,id LIMIT 20 OFFSET $4", c, q.YearID, q.Search, (q.Page-1)*20)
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
func (s Postgres) Options(ctx context.Context, h []byte, c, kind string, q Query) (Page[Choice], error) {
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
	switch kind {
	case "years":
		source = `SELECT y.id,y.title,y.starts_on::text||' — '||y.ends_on::text detail,y.active,''::text class_id,''::text space_id,''::text space_title,0 theory,0 practical FROM education_years y WHERE y.center=$1 AND y.deleted_at IS NULL AND ($2='' OR y.id::text=$2) AND $3::text IS NOT NULL AND $4::text IS NOT NULL`
	case "patterns":
		source = `SELECT b.id,b.title,p.title detail,b.active,''::text class_id,''::text space_id,''::text space_title,0 theory,0 practical FROM calendar_bell_patterns b JOIN education_periods p ON p.center=b.center AND p.id=b.period_id WHERE b.center=$1 AND b.year_id::text=$2 AND b.deleted_at IS NULL AND p.deleted_at IS NULL AND $3::text IS NOT NULL AND $4::text IS NOT NULL`
	case "classes":
		source = `SELECT k.id,k.title,k.code detail,k.active,k.id::text class_id,''::text space_id,''::text space_title,0 theory,0 practical FROM education_classes k WHERE k.center=$1 AND k.year_id::text=$2 AND k.deleted_at IS NULL AND $3::text IS NOT NULL AND $4::text IS NOT NULL`
	case "offerings":
		source = `SELECT o.id,o.title,k.title detail,o.active,o.class_id::text,s.id::text space_id,s.title space_title,o.theory_minutes theory,o.practical_minutes practical FROM education_offerings o JOIN education_classes k ON k.center=o.center AND k.id=o.class_id JOIN education_spaces s ON s.center=o.center AND s.id=o.preferred_space_id WHERE o.center=$1 AND o.year_id::text=$2 AND ($3='' OR o.class_id::text=$3) AND ($4='' OR o.id::text=$4) AND o.deleted_at IS NULL AND k.deleted_at IS NULL AND (($8<>'' AND o.period_id::text=$8) OR ($8='' AND ($7='' OR EXISTS(SELECT FROM calendar_bell_patterns b WHERE b.center=o.center AND b.id::text=$7 AND b.year_id=o.year_id AND b.period_id=o.period_id AND b.deleted_at IS NULL))))`
	case "spaces":
		source = `SELECT s.id,s.title,s.location detail,s.active,''::text class_id,s.id::text space_id,s.title space_title,0 theory,0 practical FROM education_spaces s WHERE s.center=$1 AND s.deleted_at IS NULL AND $2::text IS NOT NULL AND $3::text IS NOT NULL AND $4::text IS NOT NULL`
	case "instructors":
		source = `SELECT i.id,a.display_name title,a.username detail,m.active AND m.deleted_at IS NULL AND m.role='teacher' AND r.deleted_at IS NULL active,''::text class_id,''::text space_id,''::text space_title,0 theory,0 practical FROM education_offering_instructors oi JOIN education_instructors i ON i.center=oi.center AND i.id=oi.instructor_id JOIN accounts a ON a.id=i.account_id JOIN memberships m ON m.center=i.center AND m.account_id=i.account_id JOIN roles r ON r.code=m.role WHERE oi.center=$1 AND oi.year_id::text=$2 AND oi.offering_id::text=$4 AND i.deleted_at IS NULL AND $3::text IS NOT NULL`
	default:
		return out, Invalid
	}
	if kind != "offerings" {
		source += ` AND $7::text IS NOT NULL AND $8::text IS NOT NULL`
	}
	filter := ` FROM (` + source + `) x WHERE ($5='' OR strpos(translate(title||' '||detail,'يك','یک'),$5)>0)`
	if e = tx.QueryRowContext(ctx, "SELECT count(*)"+filter+" AND $6::integer=0", c, q.YearID, q.ClassID, q.OfferingID, q.Search, 0, q.PatternID, q.PeriodID).Scan(&out.Total); e != nil {
		return out, e
	}
	rows, e := tx.QueryContext(ctx, "SELECT id,title,detail,active,class_id,space_id,space_title,theory,practical"+filter+" ORDER BY title,id LIMIT 20 OFFSET $6", c, q.YearID, q.ClassID, q.OfferingID, q.Search, (q.Page-1)*20, q.PatternID, q.PeriodID)
	if e != nil {
		return out, e
	}
	defer rows.Close()
	for rows.Next() {
		var v Choice
		if e = rows.Scan(&v.ID, &v.Title, &v.Detail, &v.Active, &v.ClassID, &v.SpaceID, &v.SpaceTitle, &v.TheoryMinutes, &v.PracticalMinutes); e != nil {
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
	if e = tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT FROM calendar_weekly_plans WHERE center=$1 AND id::text=$2)", c, id).Scan(&exists); e != nil {
		return out, e
	}
	if !exists {
		return out, Missing
	}
	source := ` FROM (SELECT e.id,e.actor_id,e.reason,e.before_state,e.after_state,e.created_at,'save' action FROM calendar_weekly_events e WHERE e.center=$1 AND e.record_id::text=$2 UNION ALL SELECT -d.id,d.actor_id,'' reason,NULL::jsonb,NULL::jsonb,d.created_at,d.action FROM deletion_events d WHERE d.center=$1 AND d.resource='weekly-plans' AND d.record_key=$2) x JOIN accounts a ON a.id=x.actor_id`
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
