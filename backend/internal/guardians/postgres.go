package guardians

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
	a, e := access.Require(ctx, tx, h, c, "guardians.view")
	if errors.Is(e, access.Denied) {
		return access.Require(ctx, tx, h, c, "guardians.manage")
	}
	return a, e
}

// Family authority is the explicit relationship, not an administrative role.
func familyActor(ctx context.Context, tx *sql.Tx, h []byte, c string) (access.Actor, error) {
	var a access.Actor
	e := tx.QueryRowContext(ctx, `SELECT a.id,a.username FROM sessions s JOIN memberships m USING(account_id,center) JOIN accounts a ON a.id=m.account_id JOIN roles r ON r.code=m.role WHERE s.token_hash=$1 AND s.center=$2 AND s.expires_at>now() AND m.active AND m.deleted_at IS NULL AND r.deleted_at IS NULL FOR SHARE OF m`, h, c).Scan(&a.ID, &a.Username)
	if errors.Is(e, sql.ErrNoRows) {
		return a, access.Denied
	}
	return a, e
}
func mapError(e error) error {
	var p *pq.Error
	if errors.As(e, &p) {
		switch p.Code {
		case "23505", "23P01":
			return RuleError{"برای این ولی و هنرجو، ارتباط فعال با بازهٔ هم‌پوشان وجود دارد؛ ارتباط قبلی را ویرایش کنید."}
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

const linkColumns = `l.id,g.username,g.display_name,s.username,s.display_name,l.kind,k.title,l.starts_on::text,l.ends_on::text,l.active,l.view_enrollment,l.view_classes,l.view_units,l.view_attendance,l.view_learning,l.revision,
 CASE WHEN NOT l.active THEN 'inactive' WHEN NOT gm.active OR NOT sm.active THEN 'member-inactive' WHEN (now() AT TIME ZONE c.timezone)::date<l.starts_on THEN 'scheduled' WHEN (now() AT TIME ZONE c.timezone)::date>l.ends_on THEN 'expired' ELSE 'active' END`
const linkTables = ` FROM guardian_links l JOIN accounts g ON g.id=l.guardian_id JOIN accounts s ON s.id=l.student_id JOIN guardian_relationship_kinds k ON k.code=l.kind JOIN centers c ON c.slug=l.center JOIN memberships gm ON gm.account_id=l.guardian_id AND gm.center=l.center JOIN memberships sm ON sm.account_id=l.student_id AND sm.center=l.center `

type scanner interface{ Scan(...any) error }

func scanLink(row scanner) (Link, error) {
	var v Link
	e := row.Scan(&v.ID, &v.Guardian, &v.GuardianName, &v.Student, &v.StudentName, &v.Kind, &v.KindTitle, &v.StartsOn, &v.EndsOn, &v.Active, &v.Scopes.Enrollment, &v.Scopes.Classes, &v.Scopes.Units, &v.Scopes.Attendance, &v.Scopes.Learning, &v.Revision, &v.Status)
	return v, mapError(e)
}
func load(ctx context.Context, tx *sql.Tx, c, id string, lock bool) (Link, error) {
	suffix := ""
	if lock {
		suffix = " FOR UPDATE OF l"
	}
	return scanLink(tx.QueryRowContext(ctx, "SELECT "+linkColumns+linkTables+" WHERE l.center=$1 AND l.id::text=$2 AND l.deleted_at IS NULL"+suffix, c, id))
}
func (s Postgres) Read(ctx context.Context, h []byte, c, id string) (Link, error) {
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return Link{}, e
	}
	defer tx.Rollback()
	if _, e = readActor(ctx, tx, h, c); e != nil {
		return Link{}, e
	}
	return load(ctx, tx, c, id, false)
}
func (s Postgres) List(ctx context.Context, h []byte, c string, q Query) (Page[Link], error) {
	out := Page[Link]{Items: []Link{}, Page: q.Page, PageSize: 20}
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	if _, e = readActor(ctx, tx, h, c); e != nil {
		return out, e
	}
	filter := linkTables + ` WHERE l.center=$1 AND l.deleted_at IS NULL AND ($2='' OR strpos(translate(g.display_name||' '||g.username||' '||coalesce(g.mobile,'')||' '||s.display_name||' '||s.username||' '||coalesce(s.mobile,''),'يك','یک'),$2)>0) AND ($3='' OR s.username=$3)`
	if e = tx.QueryRowContext(ctx, "SELECT count(*)"+filter, c, q.Search, q.Student).Scan(&out.Total); e != nil {
		return out, e
	}
	rows, e := tx.QueryContext(ctx, "SELECT "+linkColumns+filter+" ORDER BY s.display_name,g.display_name,l.starts_on DESC,l.id LIMIT 20 OFFSET $4", c, q.Search, q.Student, (q.Page-1)*20)
	if e != nil {
		return out, e
	}
	defer rows.Close()
	for rows.Next() {
		v, e := scanLink(rows)
		if e != nil {
			return out, e
		}
		out.Items = append(out.Items, v)
	}
	return out, rows.Err()
}
func account(ctx context.Context, tx *sql.Tx, c, user string, student, active bool) (int64, error) {
	var id int64
	var enabled bool
	var role string
	e := tx.QueryRowContext(ctx, `SELECT a.id,m.active,m.role FROM accounts a JOIN memberships m ON m.account_id=a.id WHERE m.center=$1 AND a.username=$2 AND m.deleted_at IS NULL FOR SHARE OF m`, c, user).Scan(&id, &enabled, &role)
	if e != nil {
		return id, mapError(e)
	}
	if active && (!enabled || (student && role != "student")) {
		return id, RuleError{"حساب ولی باید در همین مرکز فعال باشد و هنرجو عضویت فعال با نقش هنرجو داشته باشد."}
	}
	return id, nil
}
func (s Postgres) Save(ctx context.Context, h []byte, c, id string, cmd Command) (out Link, result error) {
	defer func() { result = mapError(result) }()
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	a, e := access.Require(ctx, tx, h, c, "guardians.manage")
	if e != nil {
		return out, e
	}
	if _, e = tx.ExecContext(ctx, "SELECT pg_advisory_xact_lock(hashtext($1))", "guardian:"+c+":"+strconv.FormatInt(a.ID, 10)+":"+cmd.RequestID); e != nil {
		return out, e
	}
	raw, _ := json.Marshal(struct {
		ID      string
		Command Command
	}{id, cmd})
	sum := sha256.Sum256(raw)
	var fingerprint []byte
	var prior string
	e = tx.QueryRowContext(ctx, "SELECT fingerprint,link_id FROM guardian_commands WHERE center=$1 AND actor_id=$2 AND request_id=$3", c, a.ID, cmd.RequestID).Scan(&fingerprint, &prior)
	if e == nil {
		if string(fingerprint) != string(sum[:]) {
			return out, Conflict
		}
		return load(ctx, tx, c, prior, false)
	}
	if !errors.Is(e, sql.ErrNoRows) {
		return out, e
	}
	var before *Link
	if id != "" {
		old, e := load(ctx, tx, c, id, true)
		if e != nil {
			return out, e
		}
		if old.Revision != cmd.ExpectedRevision {
			return out, Conflict
		}
		if old.Guardian != cmd.Value.Guardian || old.Student != cmd.Value.Student {
			return out, RuleError{"هویت ولی و هنرجوی ارتباط قابل جابه‌جایی نیست؛ ارتباط جداگانه ثبت کنید."}
		}
		before = &old
	} else if cmd.ExpectedRevision != 0 {
		return out, Invalid
	}
	v := cmd.Value
	guardian, e := account(ctx, tx, c, v.Guardian, false, id == "" || v.Active)
	if e != nil {
		return out, e
	}
	student, e := account(ctx, tx, c, v.Student, true, id == "" || v.Active)
	if e != nil {
		return out, e
	}
	if id == "" {
		e = tx.QueryRowContext(ctx, `INSERT INTO guardian_links(center,guardian_id,student_id,kind,starts_on,ends_on,active,view_enrollment,view_classes,view_units,view_attendance,view_learning) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`, c, guardian, student, v.Kind, v.StartsOn, v.EndsOn, v.Active, v.Scopes.Enrollment, v.Scopes.Classes, v.Scopes.Units, v.Scopes.Attendance, v.Scopes.Learning).Scan(&id)
	} else {
		_, e = tx.ExecContext(ctx, `UPDATE guardian_links SET kind=$3,starts_on=$4,ends_on=$5,active=$6,view_enrollment=$7,view_classes=$8,view_units=$9,view_attendance=$10,view_learning=$11,revision=revision+1 WHERE center=$1 AND id=$2`, c, id, v.Kind, v.StartsOn, v.EndsOn, v.Active, v.Scopes.Enrollment, v.Scopes.Classes, v.Scopes.Units, v.Scopes.Attendance, v.Scopes.Learning)
	}
	if e != nil {
		return out, e
	}
	out, e = load(ctx, tx, c, id, false)
	if e != nil {
		return out, e
	}
	oldJSON, _ := json.Marshal(before)
	newJSON, _ := json.Marshal(out)
	if _, e = tx.ExecContext(ctx, "INSERT INTO guardian_events(center,link_id,actor_id,reason,before_state,after_state) VALUES($1,$2,$3,$4,$5,$6)", c, id, a.ID, v.Reason, string(oldJSON), string(newJSON)); e != nil {
		return out, e
	}
	if _, e = tx.ExecContext(ctx, "INSERT INTO guardian_commands VALUES($1,$2,$3,$4,$5)", c, a.ID, cmd.RequestID, sum[:], id); e != nil {
		return out, e
	}
	return out, tx.Commit()
}
