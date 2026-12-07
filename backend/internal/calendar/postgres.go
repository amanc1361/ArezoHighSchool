package calendar

import (
	"arezo/internal/access"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"errors"
	"github.com/lib/pq"
	"time"
)

type Postgres struct{ DB *sql.DB }

func reader(ctx context.Context, tx *sql.Tx, h []byte, c string) (access.Actor, error) {
	a, e := access.Require(ctx, tx, h, c, "calendar.constraints.view")
	if errors.Is(e, access.Denied) {
		return access.Require(ctx, tx, h, c, "calendar.constraints.manage")
	}
	return a, e
}

const columns = ` b.id,b.revision,b.year_id,b.title,b.scope,coalesce(b.space_id::text,b.instructor_id::text,''),b.starts_on::text,b.ends_on::text,b.start_minute,b.end_minute,b.reason,b.active,coalesce(s.title,a.display_name,'تمام مرکز') `
const joins = ` FROM calendar_blackouts b LEFT JOIN education_spaces s ON s.center=b.center AND s.id=b.space_id LEFT JOIN education_instructors i ON i.center=b.center AND i.id=b.instructor_id LEFT JOIN accounts a ON a.id=i.account_id `

type scanner interface{ Scan(...any) error }

func scan(row scanner) (Record, error) {
	var v Record
	e := row.Scan(&v.ID, &v.Revision, &v.YearID, &v.Title, &v.Scope, &v.ResourceID, &v.StartsOn, &v.EndsOn, &v.StartMinute, &v.EndMinute, &v.Reason, &v.Active, &v.ResourceTitle)
	if errors.Is(e, sql.ErrNoRows) {
		e = Missing
	}
	return v, e
}
func load(ctx context.Context, tx *sql.Tx, c, id string, lock bool) (Record, error) {
	suffix := ""
	if lock {
		suffix = " FOR UPDATE OF b"
	}
	return scan(tx.QueryRowContext(ctx, "SELECT "+columns+joins+" WHERE b.center=$1 AND b.id::text=$2 AND b.deleted_at IS NULL"+suffix, c, id))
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
	filter := ` WHERE b.center=$1 AND b.year_id::text=$2 AND b.deleted_at IS NULL AND ($3='' OR strpos(translate(b.title||' '||b.reason||' '||coalesce(s.title,a.display_name,''),'يك','یک'),$3)>0) AND ($4='' OR b.scope=$4) AND ($5='' OR nullif($5,'')::date BETWEEN b.starts_on AND b.ends_on)`
	if e = tx.QueryRowContext(ctx, "SELECT count(*)"+joins+filter, c, q.YearID, q.Search, q.Scope, q.Date).Scan(&out.Total); e != nil {
		return out, e
	}
	rows, e := tx.QueryContext(ctx, "SELECT "+columns+joins+filter+" ORDER BY b.starts_on,b.start_minute,b.id LIMIT 20 OFFSET $6", c, q.YearID, q.Search, q.Scope, q.Date, (q.Page-1)*20)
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
			if p.Message == "future published schedule depends on this record; withdraw future sessions before changing it" {
				result = RuleError{"این محدودیت با جلسات آیندهٔ منتشرشده تداخل دارد؛ ابتدا جلسات آیندهٔ نسخهٔ مربوط را لغو کنید."}
			} else {
				result = RuleError{"سال یا منبع انتخاب‌شده معتبر نیست؛ اطلاعات را بازخوانی کنید."}
			}
		}
	}()
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	actor, e := access.Require(ctx, tx, h, c, "calendar.constraints.manage")
	if e != nil {
		return out, e
	}
	if _, e = tx.ExecContext(ctx, "SELECT pg_advisory_xact_lock(hashtext($1))", c+":"+cmd.RequestID); e != nil {
		return out, e
	}
	raw, _ := json.Marshal(struct {
		ID      string
		Command Command
	}{id, cmd})
	hash := sha256.Sum256(raw)
	var prior string
	var fingerprint []byte
	e = tx.QueryRowContext(ctx, "SELECT record_id,fingerprint FROM calendar_blackout_commands WHERE center=$1 AND actor_id=$2 AND request_id=$3", c, actor.ID, cmd.RequestID).Scan(&prior, &fingerprint)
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
	e = tx.QueryRowContext(ctx, "SELECT starts_on::text,ends_on::text,active FROM education_years WHERE center=$1 AND id::text=$2 AND deleted_at IS NULL FOR SHARE", c, v.YearID).Scan(&start, &end, &active)
	if e == sql.ErrNoRows {
		return out, Invalid
	}
	if e != nil {
		return out, e
	}
	if v.StartsOn < start || v.EndsOn > end || v.Active && !active {
		return out, RuleError{"بازهٔ مسدودی باید داخل سال تحصیلی باشد و برای مسدودی فعال، سال نیز فعال باشد."}
	}
	if v.Scope == "space" {
		e = tx.QueryRowContext(ctx, "SELECT active FROM education_spaces WHERE center=$1 AND id::text=$2 AND deleted_at IS NULL FOR SHARE", c, v.ResourceID).Scan(&active)
	} else if v.Scope == "instructor" {
		e = tx.QueryRowContext(ctx, `SELECT m.active AND m.role='teacher' AND r.deleted_at IS NULL FROM education_instructors i JOIN memberships m ON m.center=i.center AND m.account_id=i.account_id JOIN roles r ON r.code=m.role WHERE i.center=$1 AND i.id::text=$2 AND i.year_id::text=$3 AND i.deleted_at IS NULL AND m.deleted_at IS NULL FOR SHARE OF i,m`, c, v.ResourceID, v.YearID).Scan(&active)
	}
	if e == sql.ErrNoRows {
		return out, Invalid
	}
	if e != nil {
		return out, e
	}
	if v.Scope != "center" && v.Active && !active {
		return out, RuleError{"منبع مسدودی باید در همین مرکز و سال فعال باشد."}
	}
	var space, instructor any
	if v.Scope == "space" {
		space = v.ResourceID
	}
	if v.Scope == "instructor" {
		instructor = v.ResourceID
	}
	if id == "" {
		e = tx.QueryRowContext(ctx, `INSERT INTO calendar_blackouts(center,year_id,title,scope,space_id,instructor_id,starts_on,ends_on,start_minute,end_minute,reason,active) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`, c, v.YearID, v.Title, v.Scope, space, instructor, v.StartsOn, v.EndsOn, v.StartMinute, v.EndMinute, v.Reason, v.Active).Scan(&id)
	} else {
		_, e = tx.ExecContext(ctx, `UPDATE calendar_blackouts SET title=$3,scope=$4,space_id=$5,instructor_id=$6,starts_on=$7,ends_on=$8,start_minute=$9,end_minute=$10,reason=$11,active=$12,revision=revision+1 WHERE center=$1 AND id::text=$2`, c, id, v.Title, v.Scope, space, instructor, v.StartsOn, v.EndsOn, v.StartMinute, v.EndMinute, v.Reason, v.Active)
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
	if _, e = tx.ExecContext(ctx, "INSERT INTO calendar_blackout_events(center,record_id,actor_id,reason,before_state,after_state) VALUES($1,$2,$3,$4,$5,$6)", c, id, actor.ID, v.Reason, string(old), string(next)); e != nil {
		return out, e
	}
	if _, e = tx.ExecContext(ctx, "INSERT INTO calendar_blackout_commands VALUES($1,$2,$3,$4,$5)", c, actor.ID, cmd.RequestID, hash[:], id); e != nil {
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
	if kind == "years" {
		filter := ` FROM education_years y JOIN centers c ON c.slug=y.center WHERE y.center=$1 AND y.deleted_at IS NULL AND ($2='00000000-0000-0000-0000-000000000000' OR y.id::text=$2) AND ($3='' OR strpos(translate(y.title,'يك','یک'),$3)>0)`
		if e = tx.QueryRowContext(ctx, "SELECT count(*)"+filter, c, q.YearID, q.Search).Scan(&out.Total); e != nil {
			return out, e
		}
		rows, e := tx.QueryContext(ctx, "SELECT y.id,y.title,y.active,y.starts_on::text,y.ends_on::text,c.timezone"+filter+" ORDER BY y.starts_on DESC,y.id LIMIT 20 OFFSET $4", c, q.YearID, q.Search, (q.Page-1)*20)
		if e != nil {
			return out, e
		}
		defer rows.Close()
		for rows.Next() {
			var v Choice
			if e = rows.Scan(&v.ID, &v.Title, &v.Active, &v.StartsOn, &v.EndsOn, &v.Timezone); e != nil {
				return out, e
			}
			out.Items = append(out.Items, v)
		}
		return out, rows.Err()
	}
	source := `SELECT s.id,s.title,s.location detail FROM education_spaces s WHERE s.center=$1 AND s.active AND s.deleted_at IS NULL AND $2::text<>''`
	if kind == "instructor" {
		source = `SELECT i.id,a.display_name title,a.username detail FROM education_instructors i JOIN accounts a ON a.id=i.account_id JOIN memberships m ON m.center=i.center AND m.account_id=i.account_id JOIN roles r ON r.code=m.role WHERE i.center=$1 AND i.year_id::text=$2 AND i.deleted_at IS NULL AND m.active AND m.deleted_at IS NULL AND m.role='teacher' AND r.deleted_at IS NULL`
	}
	filter := ` FROM (` + source + `) x WHERE ($3='' OR strpos(translate(title||' '||detail,'يك','یک'),$3)>0)`
	if e = tx.QueryRowContext(ctx, "SELECT count(*)"+filter, c, q.YearID, q.Search).Scan(&out.Total); e != nil {
		return out, e
	}
	rows, e := tx.QueryContext(ctx, "SELECT id,title,detail"+filter+" ORDER BY title,id LIMIT 20 OFFSET $4", c, q.YearID, q.Search, (q.Page-1)*20)
	if e != nil {
		return out, e
	}
	defer rows.Close()
	for rows.Next() {
		v := Choice{Active: true}
		if e = rows.Scan(&v.ID, &v.Title, &v.Detail); e != nil {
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
	if e = tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT FROM calendar_blackouts WHERE center=$1 AND id::text=$2)", c, id).Scan(&exists); e != nil {
		return out, e
	}
	if !exists {
		return out, Missing
	}
	source := ` FROM (SELECT e.id,e.actor_id,e.reason,e.before_state,e.after_state,e.created_at,'save' action FROM calendar_blackout_events e WHERE e.center=$1 AND e.record_id::text=$2 UNION ALL SELECT -d.id,d.actor_id,'' reason,NULL::jsonb,NULL::jsonb,d.created_at,d.action FROM deletion_events d WHERE d.center=$1 AND d.resource='calendar-blackouts' AND d.record_key=$2) x JOIN accounts a ON a.id=x.actor_id `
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

// Check is a staff preview using half-open minute intervals. Session publication
// must integrate this predicate into its own reservation transaction and locking
// protocol; this independent preview does not reserve anything.
func (s Postgres) Check(ctx context.Context, h []byte, c string, w Window) ([]Record, error) {
	out := []Record{}
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	if _, e = reader(ctx, tx, h, c); e != nil {
		return out, e
	}
	return FindBlackouts(ctx, tx, c, w)
}

// FindBlackouts is the shared predicate for authorized calendar consumers.
// The caller owns authorization, transaction isolation and any reservation locks.
func FindBlackouts(ctx context.Context, tx *sql.Tx, c string, w Window) ([]Record, error) {
	out := []Record{}
	rows, e := tx.QueryContext(ctx, "SELECT "+columns+joins+` WHERE b.center=$1 AND b.year_id::text=$2 AND b.deleted_at IS NULL AND b.active AND $3::date BETWEEN b.starts_on AND b.ends_on AND b.start_minute<$5 AND b.end_minute>$4 AND (b.scope='center' OR b.space_id::text=$6 OR b.instructor_id::text=ANY($7::text[])) ORDER BY b.starts_on,b.id`, c, w.YearID, w.Date, w.StartMinute, w.EndMinute, w.SpaceID, pq.Array(w.InstructorIDs))
	if e != nil {
		return out, e
	}
	defer rows.Close()
	for rows.Next() {
		v, e := scan(rows)
		if e != nil {
			return out, e
		}
		out = append(out, v)
	}
	return out, rows.Err()
}
