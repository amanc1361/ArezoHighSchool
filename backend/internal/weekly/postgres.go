package weekly

import (
	"arezo/internal/access"
	"arezo/internal/timetable"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"errors"
	"github.com/lib/pq"
)

type Postgres struct{ DB *sql.DB }

func reader(ctx context.Context, tx *sql.Tx, h []byte, c string) (access.Actor, error) {
	a, e := access.Require(ctx, tx, h, c, "calendar.weekly.view")
	if errors.Is(e, access.Denied) {
		return access.Require(ctx, tx, h, c, "calendar.weekly.manage")
	}
	return a, e
}
func loadPattern(ctx context.Context, tx *sql.Tx, c, id string) (timetable.Record, error) {
	var v timetable.Record
	var shifts, slots []byte
	e := tx.QueryRowContext(ctx, `SELECT b.id,b.revision,b.year_id,b.period_id,b.title,b.starts_on::text,b.ends_on::text,b.active,b.shifts,b.slots,p.title FROM calendar_bell_patterns b JOIN education_periods p ON p.center=b.center AND p.id=b.period_id WHERE b.center=$1 AND b.id::text=$2 AND b.deleted_at IS NULL FOR SHARE OF b`, c, id).Scan(&v.ID, &v.Revision, &v.YearID, &v.PeriodID, &v.Title, &v.StartsOn, &v.EndsOn, &v.Active, &shifts, &slots, &v.PeriodTitle)
	if e == sql.ErrNoRows {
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
func (s Postgres) Pattern(ctx context.Context, h []byte, c, id string) (timetable.Record, error) {
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return timetable.Record{}, e
	}
	defer tx.Rollback()
	if _, e = reader(ctx, tx, h, c); e != nil {
		return timetable.Record{}, e
	}
	return loadPattern(ctx, tx, c, id)
}
func load(ctx context.Context, tx *sql.Tx, c, id string, lock bool) (Record, error) {
	v := Record{Input: Input{ClassIDs: []string{}, Entries: []Entry{}, Goals: []Goal{}}}
	var raw []byte
	suffix := ""
	if lock {
		suffix = " FOR UPDATE"
	}
	e := tx.QueryRowContext(ctx, `SELECT id,revision,year_id,pattern_id,title,active,pattern_snapshot FROM calendar_weekly_plans WHERE center=$1 AND id::text=$2 AND deleted_at IS NULL`+suffix, c, id).Scan(&v.ID, &v.Revision, &v.YearID, &v.PatternID, &v.Title, &v.Active, &raw)
	if e == sql.ErrNoRows {
		return v, Missing
	}
	if e != nil {
		return v, e
	}
	if e = json.Unmarshal(raw, &v.Pattern); e != nil {
		return v, e
	}
	rows, e := tx.QueryContext(ctx, "SELECT class_id FROM calendar_weekly_classes WHERE center=$1 AND plan_id::text=$2 ORDER BY class_id", c, id)
	if e != nil {
		return v, e
	}
	for rows.Next() {
		var id string
		if e = rows.Scan(&id); e != nil {
			rows.Close()
			return v, e
		}
		v.ClassIDs = append(v.ClassIDs, id)
	}
	e = rows.Err()
	rows.Close()
	if e != nil {
		return v, e
	}
	rows, e = tx.QueryContext(ctx, `SELECT e.id,e.class_id,e.offering_id,e.space_id,e.slot_ids,e.lesson_kind,e.note,coalesce((SELECT array_agg(i.instructor_id::text ORDER BY i.instructor_id) FROM calendar_weekly_instructors i WHERE i.center=e.center AND i.plan_id=e.plan_id AND i.entry_id=e.id),ARRAY[]::text[]) FROM calendar_weekly_entries e WHERE e.center=$1 AND e.plan_id::text=$2 ORDER BY e.id`, c, id)
	if e != nil {
		return v, e
	}
	for rows.Next() {
		var x Entry
		var slots, teachers pq.StringArray
		if e = rows.Scan(&x.ID, &x.ClassID, &x.OfferingID, &x.SpaceID, &slots, &x.LessonKind, &x.Note, &teachers); e != nil {
			rows.Close()
			return v, e
		}
		x.SlotIDs = []string(slots)
		x.InstructorIDs = []string(teachers)
		v.Entries = append(v.Entries, x)
	}
	e = rows.Err()
	rows.Close()
	if e != nil {
		return v, e
	}
	rows, e = tx.QueryContext(ctx, "SELECT offering_id,minutes FROM calendar_weekly_goals WHERE center=$1 AND plan_id::text=$2 ORDER BY offering_id", c, id)
	if e != nil {
		return v, e
	}
	defer rows.Close()
	for rows.Next() {
		var g Goal
		if e = rows.Scan(&g.OfferingID, &g.Minutes); e != nil {
			return v, e
		}
		v.Goals = append(v.Goals, g)
	}
	return v, rows.Err()
}
func candidate(ctx context.Context, tx *sql.Tx, c, id string, v Input) (Record, error) {
	if id != "" {
		old, e := load(ctx, tx, c, id, false)
		if e != nil {
			return Record{}, e
		}
		if old.YearID != v.YearID || old.PatternID != v.PatternID {
			return Record{}, Conflict
		}
		old.Input = v
		return old, nil
	}
	pattern, e := loadPattern(ctx, tx, c, v.PatternID)
	if e != nil {
		return Record{}, e
	}
	if pattern.YearID != v.YearID {
		return Record{}, Invalid
	}
	return Record{Input: v, Pattern: pattern}, nil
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
	v, e := load(ctx, tx, c, id, false)
	if e != nil {
		return Detail{}, e
	}
	return inspect(ctx, tx, c, v)
}
func (s Postgres) Check(ctx context.Context, h []byte, c, id string, v Input) (Detail, error) {
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return Detail{}, e
	}
	defer tx.Rollback()
	if _, e = reader(ctx, tx, h, c); e != nil {
		return Detail{}, e
	}
	record, e := candidate(ctx, tx, c, id, v)
	if e != nil {
		return Detail{}, e
	}
	return inspect(ctx, tx, c, record)
}
func (s Postgres) Save(ctx context.Context, h []byte, c, id string, cmd Command) (out Detail, result error) {
	defer func() {
		var p *pq.Error
		if errors.As(result, &p) && (p.Code == "23503" || p.Code == "23514") {
			result = RuleError{"مراجع کلاس، ارائه و منابع را بازخوانی کنید؛ یکی از انتخاب‌ها معتبر نیست."}
		}
	}()
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	actor, e := access.Require(ctx, tx, h, c, "calendar.weekly.manage")
	if e != nil {
		return out, e
	}
	if _, e = tx.ExecContext(ctx, "SELECT pg_advisory_xact_lock(hashtext($1))", c+":weekly:"+cmd.RequestID); e != nil {
		return out, e
	}
	raw, _ := json.Marshal(struct {
		ID      string
		Command Command
	}{id, cmd})
	hash := sha256.Sum256(raw)
	var prior string
	var fingerprint []byte
	e = tx.QueryRowContext(ctx, "SELECT record_id,fingerprint FROM calendar_weekly_commands WHERE center=$1 AND actor_id=$2 AND request_id=$3", c, actor.ID, cmd.RequestID).Scan(&prior, &fingerprint)
	if e == nil {
		if string(fingerprint) != string(hash[:]) {
			return out, Conflict
		}
		v, e := load(ctx, tx, c, prior, false)
		if e != nil {
			return out, e
		}
		return inspect(ctx, tx, c, v)
	}
	if !errors.Is(e, sql.ErrNoRows) {
		return out, e
	}
	var before *Record
	if id != "" {
		old, e := load(ctx, tx, c, id, true)
		if e != nil {
			return out, e
		}
		if old.Revision != cmd.ExpectedRevision || old.PatternID != cmd.Value.PatternID || old.YearID != cmd.Value.YearID {
			return out, Conflict
		}
		before = &old
	}
	record, e := candidate(ctx, tx, c, id, cmd.Value)
	if e != nil {
		return out, e
	}
	if e = references(ctx, tx, c, record); e != nil {
		return out, e
	}
	out, e = inspect(ctx, tx, c, record)
	if e != nil {
		return out, e
	}
	if id == "" {
		snapshot, _ := json.Marshal(record.Pattern)
		e = tx.QueryRowContext(ctx, `INSERT INTO calendar_weekly_plans(center,year_id,pattern_id,period_id,title,active,pattern_snapshot) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id`, c, record.YearID, record.PatternID, record.Pattern.PeriodID, record.Title, record.Active, string(snapshot)).Scan(&id)
	} else {
		_, e = tx.ExecContext(ctx, "UPDATE calendar_weekly_plans SET title=$3,active=$4,revision=revision+1 WHERE center=$1 AND id::text=$2", c, id, record.Title, record.Active)
	}
	if e != nil {
		return out, e
	}
	for _, table := range []string{"calendar_weekly_instructors", "calendar_weekly_entries", "calendar_weekly_goals", "calendar_weekly_classes"} {
		if _, e = tx.ExecContext(ctx, "DELETE FROM "+table+" WHERE center=$1 AND plan_id::text=$2", c, id); e != nil {
			return out, e
		}
	}
	for _, class := range record.ClassIDs {
		if _, e = tx.ExecContext(ctx, "INSERT INTO calendar_weekly_classes VALUES($1,$2,$3,$4)", c, id, record.YearID, class); e != nil {
			return out, e
		}
	}
	for _, x := range record.Entries {
		if _, e = tx.ExecContext(ctx, "INSERT INTO calendar_weekly_entries VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)", c, x.ID, id, record.YearID, x.ClassID, x.OfferingID, x.SpaceID, pq.Array(x.SlotIDs), x.LessonKind, x.Note); e != nil {
			return out, e
		}
		for _, teacher := range x.InstructorIDs {
			if _, e = tx.ExecContext(ctx, "INSERT INTO calendar_weekly_instructors VALUES($1,$2,$3,$4,$5)", c, id, x.ID, record.YearID, teacher); e != nil {
				return out, e
			}
		}
	}
	for _, g := range record.Goals {
		if _, e = tx.ExecContext(ctx, "INSERT INTO calendar_weekly_goals VALUES($1,$2,$3,$4,$5)", c, id, record.YearID, g.OfferingID, g.Minutes); e != nil {
			return out, e
		}
	}
	saved, e := load(ctx, tx, c, id, false)
	if e != nil {
		return out, e
	}
	out.Record = saved
	old, _ := json.Marshal(before)
	next, _ := json.Marshal(saved)
	if _, e = tx.ExecContext(ctx, "INSERT INTO calendar_weekly_events(center,record_id,actor_id,reason,before_state,after_state) VALUES($1,$2,$3,$4,$5,$6)", c, id, actor.ID, cmd.Reason, string(old), string(next)); e != nil {
		return out, e
	}
	if _, e = tx.ExecContext(ctx, "INSERT INTO calendar_weekly_commands VALUES($1,$2,$3,$4,$5)", c, actor.ID, cmd.RequestID, hash[:], id); e != nil {
		return out, e
	}
	return out, tx.Commit()
}
func references(ctx context.Context, tx *sql.Tx, c string, v Record) error {
	var valid bool
	e := tx.QueryRowContext(ctx, `SELECT y.active AND y.deleted_at IS NULL AND p.deleted_at IS NULL FROM education_years y JOIN education_periods p ON p.center=y.center AND p.year_id=y.id WHERE y.center=$1 AND y.id::text=$2 AND p.id::text=$3 FOR SHARE OF y,p`, c, v.YearID, v.Pattern.PeriodID).Scan(&valid)
	if e == sql.ErrNoRows {
		return Invalid
	}
	if e != nil {
		return e
	}
	if !valid {
		return RuleError{"سال یا دوره غیرفعال یا حذف شده است."}
	}
	var count int
	if e = tx.QueryRowContext(ctx, "SELECT count(*) FROM education_classes WHERE center=$1 AND year_id::text=$2 AND id::text=ANY($3::text[]) AND deleted_at IS NULL", c, v.YearID, pq.Array(v.ClassIDs)).Scan(&count); e != nil {
		return e
	}
	if count != len(v.ClassIDs) {
		return Invalid
	}
	for _, x := range v.Entries {
		if _, e = Resolve(v.Pattern, x.SlotIDs); e != nil {
			return e
		}
		if e = tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT FROM education_offerings WHERE center=$1 AND id::text=$2 AND year_id::text=$3 AND period_id::text=$4 AND class_id::text=$5 AND deleted_at IS NULL)`, c, x.OfferingID, v.YearID, v.Pattern.PeriodID, x.ClassID).Scan(&valid); e != nil {
			return e
		}
		if !valid {
			return RuleError{"درس انتخاب‌شده باید ارائهٔ همان کلاس و دوره باشد."}
		}
	}
	for _, g := range v.Goals {
		if e = tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT FROM education_offerings WHERE center=$1 AND id::text=$2 AND year_id::text=$3 AND period_id::text=$4 AND class_id::text=ANY($5::text[]) AND deleted_at IS NULL)`, c, g.OfferingID, v.YearID, v.Pattern.PeriodID, pq.Array(v.ClassIDs)).Scan(&valid); e != nil {
			return e
		}
		if !valid {
			return Invalid
		}
	}
	return nil
}
