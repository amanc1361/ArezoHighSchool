package enrollment

import (
	"arezo/internal/access"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"errors"
	"github.com/lib/pq"
	"strconv"
)

type Postgres struct{ DB *sql.DB }

func readActor(ctx context.Context, tx *sql.Tx, h []byte, c string) (access.Actor, error) {
	a, e := access.Require(ctx, tx, h, c, "enrollment.view")
	if errors.Is(e, access.Denied) {
		return access.Require(ctx, tx, h, c, "enrollment.manage")
	}
	return a, e
}
func mapError(e error) error {
	var p *pq.Error
	if errors.As(e, &p) {
		if p.Message == "future published schedule depends on this record; withdraw future sessions before changing it" {
			return RuleError{"این ثبت‌نام به جلسات آیندهٔ منتشرشده متصل است؛ ابتدا جلسات آیندهٔ نسخهٔ مربوط را لغو کنید."}
		}
		switch p.Code {
		case "23505", "23P01":
			return RuleError{"این ثبت‌نام یا بازهٔ عضویت با سابقهٔ موجود تداخل دارد؛ مورد موجود را بررسی کنید."}
		case "23503", "23514", "22P02":
			return Invalid
		case "40P01", "40001":
			return Conflict
		}
	}
	if errors.Is(e, sql.ErrNoRows) {
		return Missing
	}
	return e
}
func (s Postgres) write(ctx context.Context, h []byte, c, id, request, action string, expected int, payload any, run func(*sql.Tx, access.Actor, Profile) (string, error)) (out Profile, result error) {
	defer func() { result = mapError(result) }()
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	a, e := access.Require(ctx, tx, h, c, "enrollment.manage")
	if e != nil {
		return out, e
	}
	if _, e = tx.ExecContext(ctx, "SELECT pg_advisory_xact_lock(hashtext($1))", c+":"+strconv.FormatInt(a.ID, 10)+":"+request); e != nil {
		return out, e
	}
	raw, _ := json.Marshal(struct {
		ID, Action string
		Payload    any
	}{id, action, payload})
	sum := sha256.Sum256(raw)
	var prior, response []byte
	e = tx.QueryRowContext(ctx, "SELECT fingerprint,response FROM enrollment_commands WHERE center=$1 AND actor_id=$2 AND request_id=$3", c, a.ID, request).Scan(&prior, &response)
	if e == nil {
		if string(prior) != string(sum[:]) {
			return out, Conflict
		}
		if e = json.Unmarshal(response, &out); e != nil {
			return out, e
		}
		return load(ctx, tx, c, out.ID, false)
	}
	if !errors.Is(e, sql.ErrNoRows) {
		return out, e
	}
	var old Profile
	if id != "" {
		old, e = load(ctx, tx, c, id, true)
		if e != nil {
			return out, e
		}
		if old.Revision != expected {
			return out, Conflict
		}
		if e = studentUsable(ctx, tx, c, old); e != nil {
			return out, e
		}
		if e = requireYear(ctx, tx, c, old.YearID, old.StartsOn, old.EndsOn); e != nil {
			return out, e
		}
	}
	id, e = run(tx, a, old)
	if e != nil {
		return out, e
	}
	if old.ID != "" {
		if _, e = tx.ExecContext(ctx, "UPDATE student_enrollments SET revision=revision+1 WHERE center=$1 AND id=$2", c, id); e != nil {
			return out, e
		}
	}
	out, e = load(ctx, tx, c, id, false)
	if e != nil {
		return out, e
	}
	response, _ = json.Marshal(out)
	if _, e = tx.ExecContext(ctx, "INSERT INTO enrollment_commands VALUES($1,$2,$3,$4,$5)", c, a.ID, request, sum[:], string(response)); e != nil {
		return out, e
	}
	audit, _ := json.Marshal(struct {
		Before  Profile `json:"before"`
		After   Profile `json:"after"`
		Command any     `json:"command"`
	}{old, out, payload})
	if _, e = tx.ExecContext(ctx, "INSERT INTO enrollment_events(center,enrollment_id,actor_id,action,payload) VALUES($1,$2,$3,$4,$5)", c, id, a.ID, action, string(audit)); e != nil {
		return out, e
	}
	return out, tx.Commit()
}
func requireYear(ctx context.Context, tx *sql.Tx, c, id, start, end string) error {
	var active bool
	var a, b string
	e := tx.QueryRowContext(ctx, "SELECT active,starts_on::text,ends_on::text FROM education_years WHERE center=$1 AND id::text=$2 AND deleted_at IS NULL FOR SHARE", c, id).Scan(&active, &a, &b)
	if e != nil {
		return mapError(e)
	}
	if !active || start < a || end > b {
		return RuleError{"سال باید فعال باشد و بازهٔ ثبت‌نام داخل سال تحصیلی قرار بگیرد."}
	}
	return nil
}
func requireCatalog(ctx context.Context, tx *sql.Tx, c, id, kind string) error {
	var active bool
	e := tx.QueryRowContext(ctx, "SELECT active FROM education_catalog WHERE center=$1 AND id::text=$2 AND kind=$3 AND deleted_at IS NULL FOR SHARE", c, id, kind).Scan(&active)
	if e != nil {
		return mapError(e)
	}
	if !active {
		return RuleError{"رشته یا پایهٔ انتخاب‌شده غیرفعال است."}
	}
	return nil
}
func (s Postgres) Save(ctx context.Context, h []byte, c, id string, cmd Command[Profile]) (Profile, error) {
	return s.write(ctx, h, c, id, cmd.RequestID, "profile", cmd.ExpectedRevision, cmd, func(tx *sql.Tx, a access.Actor, old Profile) (string, error) {
		v := cmd.Value
		if old.ID != "" && (old.YearID != v.YearID || old.Username != v.Username) {
			return id, Invalid
		}
		if e := requireYear(ctx, tx, c, v.YearID, v.StartsOn, v.EndsOn); e != nil {
			return id, e
		}
		for kind, key := range map[string]string{"track": v.TrackID, "grade": v.GradeID} {
			if e := requireCatalog(ctx, tx, c, key, kind); e != nil {
				return id, e
			}
		}
		var account int64
		e := tx.QueryRowContext(ctx, "SELECT a.id FROM accounts a JOIN memberships m ON m.account_id=a.id WHERE m.center=$1 AND a.username=$2 AND m.role='student' AND m.active AND m.deleted_at IS NULL FOR SHARE OF m", c, v.Username).Scan(&account)
		if e != nil {
			return id, mapError(e)
		}
		if id == "" {
			e = tx.QueryRowContext(ctx, "INSERT INTO student_enrollments(center,year_id,account_id,track_id,grade_id,starts_on,ends_on,note) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id", c, v.YearID, account, v.TrackID, v.GradeID, v.StartsOn, v.EndsOn, v.Note).Scan(&id)
			return id, e
		}
		var incompatible bool
		e = tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT FROM student_class_memberships WHERE center=$1 AND enrollment_id=$2 AND deleted_at IS NULL AND (starts_on<$3::date OR ends_on>$4::date OR $5::uuid<>$6::uuid OR $7::uuid<>$8::uuid))", c, id, v.StartsOn, v.EndsOn, v.TrackID, old.TrackID, v.GradeID, old.GradeID).Scan(&incompatible)
		if e != nil {
			return id, e
		}
		if incompatible {
			return id, RuleError{"ابتدا عضویت‌های کلاس را تعیین تکلیف کنید؛ رشته، پایه یا بازه با عضویت موجود سازگار نیست."}
		}
		_, e = tx.ExecContext(ctx, "UPDATE student_enrollments SET track_id=$3,grade_id=$4,starts_on=$5,ends_on=$6,note=$7 WHERE center=$1 AND id=$2", c, id, v.TrackID, v.GradeID, v.StartsOn, v.EndsOn, v.Note)
		return id, e
	})
}

func studentUsable(ctx context.Context, tx *sql.Tx, c string, p Profile) error {
	var ok bool
	e := tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT FROM memberships m JOIN accounts a ON a.id=m.account_id WHERE m.center=$1 AND a.username=$2 AND m.active AND m.role='student' AND m.deleted_at IS NULL FOR SHARE OF m)", c, p.Username).Scan(&ok)
	if e != nil {
		return e
	}
	if !ok {
		return RuleError{"عضویت هنرجو در مرکز فعال نیست."}
	}
	return nil
}
