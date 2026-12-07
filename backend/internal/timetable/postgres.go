package timetable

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
	a, e := access.Require(ctx, tx, h, c, "calendar.bells.view")
	if errors.Is(e, access.Denied) {
		return access.Require(ctx, tx, h, c, "calendar.bells.manage")
	}
	return a, e
}

const columns = `id,revision,year_id,period_id,title,starts_on::text,ends_on::text,active,shifts,slots,(SELECT p.title FROM education_periods p WHERE p.center=calendar_bell_patterns.center AND p.id=calendar_bell_patterns.period_id) AS period_title`

type scanner interface{ Scan(...any) error }

func scan(row scanner) (Record, error) {
	var v Record
	var shifts, slots []byte
	e := row.Scan(&v.ID, &v.Revision, &v.YearID, &v.PeriodID, &v.Title, &v.StartsOn, &v.EndsOn, &v.Active, &shifts, &slots, &v.PeriodTitle)
	if errors.Is(e, sql.ErrNoRows) {
		return v, Missing
	}
	if e != nil {
		return v, e
	}
	if e = json.Unmarshal(shifts, &v.Shifts); e != nil {
		return v, e
	}
	e = json.Unmarshal(slots, &v.Slots)
	return v, e
}
func load(ctx context.Context, tx *sql.Tx, c, id string, lock bool) (Record, error) {
	suffix := ""
	if lock {
		suffix = " FOR UPDATE"
	}
	return scan(tx.QueryRowContext(ctx, "SELECT "+columns+" FROM calendar_bell_patterns WHERE center=$1 AND id::text=$2 AND deleted_at IS NULL"+suffix, c, id))
}
func (s Postgres) Read(ctx context.Context, h []byte, c, id string) (Record, error) {
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return Record{}, e
	}
	defer tx.Rollback()
	if _, e = reader(ctx, tx, h, c); e != nil {
		return Record{}, e
	}
	return load(ctx, tx, c, id, false)
}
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
	filter := ` FROM calendar_bell_patterns WHERE center=$1 AND year_id::text=$2 AND deleted_at IS NULL AND ($3='' OR strpos(translate(title,'يك','یک'),$3)>0)`
	if e = tx.QueryRowContext(ctx, "SELECT count(*)"+filter, c, q.YearID, q.Search).Scan(&out.Total); e != nil {
		return out, e
	}
	rows, e := tx.QueryContext(ctx, "SELECT "+columns+filter+" ORDER BY starts_on DESC,title,id LIMIT 20 OFFSET $4", c, q.YearID, q.Search, (q.Page-1)*20)
	if e != nil {
		return out, e
	}
	defer rows.Close()
	for rows.Next() {
		v, e := scan(rows)
		if e != nil {
			return out, e
		}
		out.Items = append(out.Items, v)
	}
	return out, rows.Err()
}
func (s Postgres) Save(ctx context.Context, h []byte, c, id string, cmd Command) (out Record, result error) {
	defer func() {
		var p *pq.Error
		if errors.As(result, &p) && (p.Code == "23503" || p.Code == "23514") {
			result = RuleError{"سال، دوره و بازهٔ اعتبار الگو را بررسی کنید."}
		}
	}()
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	actor, e := access.Require(ctx, tx, h, c, "calendar.bells.manage")
	if e != nil {
		return out, e
	}
	if _, e = tx.ExecContext(ctx, "SELECT pg_advisory_xact_lock(hashtext($1))", c+":bells:"+cmd.RequestID); e != nil {
		return out, e
	}
	raw, _ := json.Marshal(struct {
		ID      string
		Command Command
	}{id, cmd})
	hash := sha256.Sum256(raw)
	var prior string
	var fingerprint []byte
	e = tx.QueryRowContext(ctx, "SELECT record_id,fingerprint FROM calendar_bell_commands WHERE center=$1 AND actor_id=$2 AND request_id=$3", c, actor.ID, cmd.RequestID).Scan(&prior, &fingerprint)
	if e == nil {
		if string(fingerprint) != string(hash[:]) {
			return out, Conflict
		}
		return load(ctx, tx, c, prior, false)
	}
	if !errors.Is(e, sql.ErrNoRows) {
		return out, e
	}
	var before *Record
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
	var start, end string
	var active bool
	e = tx.QueryRowContext(ctx, `SELECT greatest(y.starts_on,p.starts_on)::text,least(y.ends_on,p.ends_on)::text,y.active FROM education_periods p JOIN education_years y ON y.center=p.center AND y.id=p.year_id WHERE p.center=$1 AND p.id::text=$2 AND p.year_id::text=$3 AND p.deleted_at IS NULL AND y.deleted_at IS NULL FOR SHARE OF p,y`, c, v.PeriodID, v.YearID).Scan(&start, &end, &active)
	if e == sql.ErrNoRows {
		return out, Invalid
	}
	if e != nil {
		return out, e
	}
	if v.StartsOn < start || v.EndsOn > end || v.Active && !active {
		return out, RuleError{"بازهٔ اعتبار باید داخل دوره و سال باشد؛ سال الگوی فعال نیز باید فعال باشد."}
	}
	shifts, _ := json.Marshal(v.Shifts)
	slots, _ := json.Marshal(v.Slots)
	if id == "" {
		e = tx.QueryRowContext(ctx, `INSERT INTO calendar_bell_patterns(center,year_id,period_id,title,starts_on,ends_on,active,shifts,slots) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`, c, v.YearID, v.PeriodID, v.Title, v.StartsOn, v.EndsOn, v.Active, string(shifts), string(slots)).Scan(&id)
	} else {
		_, e = tx.ExecContext(ctx, `UPDATE calendar_bell_patterns SET period_id=$3,title=$4,starts_on=$5,ends_on=$6,active=$7,shifts=$8,slots=$9,revision=revision+1 WHERE center=$1 AND id::text=$2`, c, id, v.PeriodID, v.Title, v.StartsOn, v.EndsOn, v.Active, string(shifts), string(slots))
	}
	if e != nil {
		return out, e
	}
	out, e = load(ctx, tx, c, id, false)
	if e != nil {
		return out, e
	}
	old, _ := json.Marshal(before)
	next, _ := json.Marshal(out)
	if _, e = tx.ExecContext(ctx, `INSERT INTO calendar_bell_events(center,record_id,actor_id,reason,before_state,after_state) VALUES($1,$2,$3,$4,$5,$6)`, c, id, actor.ID, cmd.Reason, string(old), string(next)); e != nil {
		return out, e
	}
	if _, e = tx.ExecContext(ctx, "INSERT INTO calendar_bell_commands VALUES($1,$2,$3,$4,$5)", c, actor.ID, cmd.RequestID, hash[:], id); e != nil {
		return out, e
	}
	return out, tx.Commit()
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
	source := `SELECT y.id,y.title,y.active,y.starts_on,y.ends_on,c.timezone,y.unit_minutes FROM education_years y JOIN centers c ON c.slug=y.center WHERE y.center=$1 AND y.deleted_at IS NULL AND ($2='' OR y.id::text=$2)`
	if kind == "periods" {
		source = `SELECT p.id,p.title,y.active,p.starts_on,p.ends_on,c.timezone,y.unit_minutes FROM education_periods p JOIN education_years y ON y.center=p.center AND y.id=p.year_id JOIN centers c ON c.slug=p.center WHERE p.center=$1 AND p.year_id::text=$2 AND p.deleted_at IS NULL AND y.deleted_at IS NULL`
	}
	filter := ` FROM (` + source + `) x WHERE ($3='' OR strpos(translate(title,'يك','یک'),$3)>0)`
	if e = tx.QueryRowContext(ctx, "SELECT count(*)"+filter, c, q.YearID, q.Search).Scan(&out.Total); e != nil {
		return out, e
	}
	rows, e := tx.QueryContext(ctx, "SELECT id,title,active,starts_on::text,ends_on::text,timezone,unit_minutes"+filter+" ORDER BY starts_on DESC,id LIMIT 20 OFFSET $4", c, q.YearID, q.Search, (q.Page-1)*20)
	if e != nil {
		return out, e
	}
	defer rows.Close()
	for rows.Next() {
		var v Choice
		if e = rows.Scan(&v.ID, &v.Title, &v.Active, &v.StartsOn, &v.EndsOn, &v.Timezone, &v.UnitMinutes); e != nil {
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
	if e = tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT FROM calendar_bell_patterns WHERE center=$1 AND id::text=$2)", c, id).Scan(&exists); e != nil {
		return out, e
	}
	if !exists {
		return out, Missing
	}
	source := ` FROM (SELECT e.id,a.display_name actor,e.reason,'save' action,e.created_at,e.before_state,e.after_state FROM calendar_bell_events e JOIN accounts a ON a.id=e.actor_id WHERE e.center=$1 AND e.record_id::text=$2 UNION ALL SELECT -e.id,a.display_name,e.action,e.action,e.created_at,NULL::jsonb,NULL::jsonb FROM deletion_events e JOIN accounts a ON a.id=e.actor_id WHERE e.center=$1 AND e.resource='bell-patterns' AND e.record_key=$2) x`
	if e = tx.QueryRowContext(ctx, "SELECT count(*)"+source, c, id).Scan(&out.Total); e != nil {
		return out, e
	}
	rows, e := tx.QueryContext(ctx, "SELECT id,actor,reason,action,created_at::text,before_state,after_state"+source+" ORDER BY created_at DESC,id DESC LIMIT 20 OFFSET $3", c, id, (p-1)*20)
	if e != nil {
		return out, e
	}
	defer rows.Close()
	for rows.Next() {
		var v Event
		var before, after []byte
		if e = rows.Scan(&v.ID, &v.Actor, &v.Reason, &v.Action, &v.CreatedAt, &before, &after); e != nil {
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
		out.Items = append(out.Items, v)
	}
	return out, rows.Err()
}
