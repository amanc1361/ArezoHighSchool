package classroom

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
type actor struct {
	access.Actor
	all, assign, grade, release, mine bool
}

func authorize(ctx context.Context, tx *sql.Tx, h []byte, c string) (actor, error) {
	a := actor{}
	for _, p := range []string{"classroom.manage", "assignments.manage", "grades.edit", "grades.publish", "classroom.mine"} {
		user, e := access.Require(ctx, tx, h, c, p)
		if e != nil {
			if errors.Is(e, access.Denied) {
				continue
			}
			return a, e
		}
		a.Actor = user
		switch p {
		case "classroom.manage":
			a.all = true
		case "assignments.manage":
			a.assign = true
		case "grades.edit":
			a.grade = true
		case "grades.publish":
			a.release = true
		case "classroom.mine":
			a.mine = true
		}
	}
	if a.ID == 0 {
		return a, access.Denied
	}
	return a, nil
}

const assignedSQL = `EXISTS(SELECT FROM education_offering_instructors oi JOIN education_instructors i ON i.center=oi.center AND i.id=oi.instructor_id WHERE oi.center=o.center AND oi.offering_id=o.id AND i.account_id=$2 AND i.deleted_at IS NULL)`
const enrolledSQL = `EXISTS(SELECT FROM student_unit_selections u JOIN student_enrollments e ON e.center=u.center AND e.id=u.enrollment_id JOIN student_class_memberships cm ON cm.center=u.center AND cm.id=u.membership_id WHERE u.center=o.center AND u.offering_id=o.id AND e.account_id=$2 AND u.deleted_at IS NULL AND e.deleted_at IS NULL AND cm.deleted_at IS NULL)`
const audienceSQL = `EXISTS(SELECT FROM learning_activities la JOIN learning_audience au ON au.center=la.center AND au.activity_id=la.id WHERE la.center=o.center AND la.offering_id=o.id AND la.state IN('published','cancelled') AND au.account_id=$2 AND la.opens_at<=now())`
const courseColumns = `o.id,o.title,k.title,y.title,p.starts_on::text,p.ends_on::text,c.timezone,course.modules,o.active AND o.deleted_at IS NULL AND y.active AND y.deleted_at IS NULL AND p.deleted_at IS NULL AND course.active AND course.deleted_at IS NULL,` + assignedSQL
const courseFrom = ` FROM education_offerings o JOIN education_classes k ON k.center=o.center AND k.id=o.class_id JOIN education_years y ON y.center=o.center AND y.id=o.year_id JOIN education_periods p ON p.center=o.center AND p.id=o.period_id JOIN education_catalog course ON course.center=o.center AND course.id=o.course_id JOIN centers c ON c.slug=o.center `
const courseVisible = `($3::boolean OR ($4::boolean AND ` + assignedSQL + `) OR ($5::boolean AND (` + enrolledSQL + ` OR ` + audienceSQL + `)))`

func courseArgs(c string, a actor) []any {
	return []any{c, a.ID, a.all, a.assign || a.grade || a.release, a.mine}
}

type scanner interface{ Scan(...any) error }

func scanCourse(row scanner, a actor) (Course, error) {
	v := Course{}
	var raw []byte
	var active, assigned bool
	e := row.Scan(&v.ID, &v.Title, &v.ClassTitle, &v.YearTitle, &v.StartsOn, &v.EndsOn, &v.Timezone, &raw, &active, &assigned)
	if e != nil {
		return v, e
	}
	if e = json.Unmarshal(raw, &v.Modules); e != nil {
		return v, e
	}
	v.Active = active
	v.Staff = a.all || assigned && (a.assign || a.grade || a.release)
	v.CanAssign = active && (a.all || assigned && a.assign)
	v.CanGrade = a.all || assigned && a.grade
	v.CanRelease = a.all || assigned && a.release
	zone, e := time.LoadLocation(v.Timezone)
	if e != nil {
		return v, e
	}
	v.Today = time.Now().In(zone).Format("2006-01-02")
	return v, nil
}
func loadCourse(ctx context.Context, tx *sql.Tx, c, id string, a actor) (Course, error) {
	args := append(courseArgs(c, a), id)
	v, e := scanCourse(tx.QueryRowContext(ctx, "SELECT "+courseColumns+courseFrom+"WHERE o.center=$1 AND o.id::text=$6 AND "+courseVisible, args...), a)
	if e == sql.ErrNoRows {
		return v, access.Denied
	}
	return v, e
}
func (s Postgres) Course(ctx context.Context, h []byte, c, id string) (Course, error) {
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return Course{}, e
	}
	defer tx.Rollback()
	a, e := authorize(ctx, tx, h, c)
	if e != nil {
		return Course{}, e
	}
	return loadCourse(ctx, tx, c, id, a)
}
func (s Postgres) Courses(ctx context.Context, h []byte, c, q string, p int) (Page[Course], error) {
	out := Page[Course]{Items: []Course{}, Page: p, PageSize: 20}
	tx, e := s.DB.BeginTx(ctx, &sql.TxOptions{Isolation: sql.LevelRepeatableRead})
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	a, e := authorize(ctx, tx, h, c)
	if e != nil {
		return out, e
	}
	args := append(courseArgs(c, a), q)
	where := `WHERE o.center=$1 AND ` + courseVisible + ` AND ($6='' OR o.title ILIKE '%'||$6||'%' OR k.title ILIKE '%'||$6||'%' OR y.title ILIKE '%'||$6||'%')`
	if e = tx.QueryRowContext(ctx, "SELECT count(*)"+courseFrom+where, args...).Scan(&out.Total); e != nil {
		return out, e
	}
	rows, e := tx.QueryContext(ctx, "SELECT "+courseColumns+courseFrom+where+" ORDER BY y.starts_on DESC,o.title,o.id LIMIT 20 OFFSET $7", append(args, (p-1)*20)...)
	if e != nil {
		return out, e
	}
	defer rows.Close()
	for rows.Next() {
		v, e := scanCourse(rows, a)
		if e != nil {
			return out, e
		}
		out.Items = append(out.Items, v)
	}
	return out, rows.Err()
}

const eligibleSQL = `SELECT DISTINCT e.account_id,a.display_name FROM student_unit_selections u JOIN student_enrollments e ON e.center=u.center AND e.id=u.enrollment_id JOIN student_class_memberships cm ON cm.center=u.center AND cm.id=u.membership_id JOIN memberships m ON m.center=e.center AND m.account_id=e.account_id JOIN accounts a ON a.id=e.account_id WHERE u.center=$1 AND u.offering_id::text=$2 AND $3::date BETWEEN u.starts_on AND u.ends_on AND $3::date BETWEEN cm.starts_on AND cm.ends_on AND $3::date BETWEEN e.starts_on AND e.ends_on AND u.deleted_at IS NULL AND e.deleted_at IS NULL AND cm.deleted_at IS NULL AND m.active AND m.deleted_at IS NULL AND m.role='student'`

func mutationError(e error) error {
	var p *pq.Error
	if errors.As(e, &p) {
		switch p.Code {
		case "23505", "40001", "40P01":
			return Conflict
		case "23503", "23514":
			return RuleError{"مرجع آموزشی تغییر کرده یا سابقهٔ قطعی به این اطلاعات متصل است؛ دوباره بررسی کنید."}
		}
	}
	return e
}
func commandPrior(ctx context.Context, tx *sql.Tx, c string, a actor, id string, payload any) (*Result, []byte, error) {
	raw, _ := json.Marshal(struct {
		ID      string
		Payload any
	}{id, payload})
	hash := sha256.Sum256(raw)
	var prior []byte
	var old []byte
	e := tx.QueryRowContext(ctx, "SELECT fingerprint,response FROM learning_commands WHERE center=$1 AND actor_id=$2 AND request_id=$3", c, a.ID, requestID(payload)).Scan(&old, &prior)
	if e == sql.ErrNoRows {
		return nil, hash[:], nil
	}
	if e != nil {
		return nil, nil, e
	}
	if string(old) != string(hash[:]) {
		return nil, nil, Conflict
	}
	var out Result
	e = json.Unmarshal(prior, &out)
	return &out, hash[:], e
}
func requestID(p any) string {
	switch v := p.(type) {
	case Command:
		return v.RequestID
	case SubmitCommand:
		return v.RequestID
	case ReviewCommand:
		return v.RequestID
	case BatchReviewCommand:
		return v.RequestID
	}
	return ""
}
func finish(ctx context.Context, tx *sql.Tx, c string, a actor, key string, hash []byte, out Result) error {
	raw, _ := json.Marshal(out)
	if _, e := tx.ExecContext(ctx, "INSERT INTO learning_commands VALUES($1,$2,$3,$4,$5)", c, a.ID, key, hash, string(raw)); e != nil {
		return e
	}
	return tx.Commit()
}
func audit(ctx context.Context, tx *sql.Tx, c, id string, a actor, action, reason string, payload any) error {
	raw, _ := json.Marshal(payload)
	_, e := tx.ExecContext(ctx, "INSERT INTO learning_events(center,activity_id,actor_id,action,reason,payload) VALUES($1,$2,$3,$4,$5,$6)", c, id, a.ID, action, reason, string(raw))
	return e
}
func lock(ctx context.Context, tx *sql.Tx, c, key string) error {
	_, e := tx.ExecContext(ctx, "SELECT pg_advisory_xact_lock(hashtext($1))", c+":learning:"+key)
	return e
}
