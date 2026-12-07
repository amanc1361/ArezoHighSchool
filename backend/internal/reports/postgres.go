package reports

import (
	"arezo/internal/access"
	"arezo/internal/guardians"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"time"
)

type Postgres struct{ DB *sql.DB }
type actor struct {
	access.Actor
	all, assigned, mine bool
}

func authorize(ctx context.Context, tx *sql.Tx, h []byte, c string) (actor, error) {
	a := actor{}
	for _, p := range []string{"reports.view", "reports.assigned", "reports.mine"} {
		user, e := access.Require(ctx, tx, h, c, p)
		if e != nil {
			if errors.Is(e, access.Denied) {
				continue
			}
			return a, e
		}
		a.Actor = user
		switch p {
		case "reports.view":
			a.all = true
		case "reports.assigned":
			a.assigned = true
		case "reports.mine":
			a.mine = true
		}
	}
	if a.ID == 0 {
		return a, access.Denied
	}
	return a, nil
}

type scope struct {
	Authority
	ID, ActorID int64
	Assigned    bool
}

func settings(ctx context.Context, tx *sql.Tx, c string) (string, string, error) {
	var zone, today string
	e := tx.QueryRowContext(ctx, "SELECT timezone,to_char(now() AT TIME ZONE timezone,'YYYY-MM-DD') FROM centers WHERE slug=$1", c).Scan(&zone, &today)
	return zone, today, e
}

const assignedCourse = `EXISTS(SELECT FROM education_offering_instructors oi JOIN education_instructors i ON i.center=oi.center AND i.id=oi.instructor_id WHERE oi.center=o.center AND oi.offering_id=o.id AND i.account_id=$3 AND i.deleted_at IS NULL)`

// Reports for an assigned teacher stay inside their current course allocation.
const relevantStudent = `(m.role='student' OR EXISTS(SELECT FROM student_enrollments e WHERE e.center=m.center AND e.account_id=m.account_id) OR EXISTS(SELECT FROM learning_audience au WHERE au.center=m.center AND au.account_id=m.account_id) OR EXISTS(SELECT FROM calendar_published_students st WHERE st.center=m.center AND st.account_id=m.account_id))`
const teacherStudent = `EXISTS(SELECT FROM education_offerings o WHERE o.center=$1 AND ` + assignedCourse + ` AND (EXISTS(SELECT FROM student_unit_selections u JOIN student_enrollments e ON e.center=u.center AND e.id=u.enrollment_id WHERE u.center=o.center AND u.offering_id=o.id AND e.account_id=m.account_id) OR EXISTS(SELECT FROM calendar_published_sessions ps JOIN calendar_published_students st ON st.center=ps.center AND st.session_id=ps.id WHERE ps.center=o.center AND ps.offering_id=o.id AND st.account_id=m.account_id) OR EXISTS(SELECT FROM learning_activities la JOIN learning_audience au ON au.center=la.center AND au.activity_id=la.id WHERE la.center=o.center AND la.offering_id=o.id AND au.account_id=m.account_id)))`

func resolve(ctx context.Context, tx *sql.Tx, h []byte, c, student string, family bool) (scope, error) {
	out := scope{}
	out.Family = family
	if family {
		a, e := guardians.FamilyAccess(ctx, tx, h, c, student)
		if e != nil {
			return out, e
		}
		out.ID = a.AccountID
		out.Student = a.Student
		out.Name = a.Name
		out.StartsOn = a.StartsOn
		out.EndsOn = a.EndsOn
		out.Attendance = a.Scopes.Attendance
		out.Learning = a.Scopes.Learning
		out.CanExport = out.Attendance || out.Learning
	} else {
		a, e := authorize(ctx, tx, h, c)
		if e != nil {
			return out, e
		}
		out.ActorID = a.ID
		if !a.all && !(a.mine && a.Username == student) && !a.assigned {
			return out, access.Denied
		}
		out.Assigned = !a.all && !(a.mine && a.Username == student)
		query := `SELECT s.id,s.username,s.display_name FROM accounts s JOIN memberships m ON m.account_id=s.id AND m.center=$1 WHERE s.username=$2 AND ` + relevantStudent
		args := []any{c, student}
		if out.Assigned {
			query += " AND " + teacherStudent
			args = append(args, a.ID)
		}
		e = tx.QueryRowContext(ctx, query, args...).Scan(&out.ID, &out.Student, &out.Name)
		if e == sql.ErrNoRows {
			return out, access.Denied
		}
		if e != nil {
			return out, e
		}
		out.Attendance = true
		out.Learning = true
		out.CanExport = a.mine && a.Username == student
		if !out.CanExport {
			_, err := access.Require(ctx, tx, h, c, "reports.export")
			if err != nil && !errors.Is(err, access.Denied) {
				return out, err
			}
			out.CanExport = err == nil
		}
	}
	var e error
	out.Timezone, out.Today, e = settings(ctx, tx, c)
	return out, e
}
func (s Postgres) Context(ctx context.Context, h []byte, c string) (Context, error) {
	out := Context{}
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	a, e := authorize(ctx, tx, h, c)
	if e != nil {
		return out, e
	}
	out.Today, out.Timezone = "", ""
	out.Timezone, out.Today, e = settings(ctx, tx, c)
	if e != nil {
		return out, e
	}
	out.CanSearch = a.all || a.assigned
	if a.mine && !out.CanSearch {
		out.SelfStudent = a.Username
	}
	return out, nil
}
func (s Postgres) Authority(ctx context.Context, h []byte, c, student string, family bool) (Authority, error) {
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return Authority{}, e
	}
	defer tx.Rollback()
	a, e := resolve(ctx, tx, h, c, student, family)
	return a.Authority, e
}
func (s Postgres) Students(ctx context.Context, h []byte, c, q string, p int) (Page[Student], error) {
	out := Page[Student]{Items: []Student{}, Page: p, PageSize: 20}
	tx, e := s.DB.BeginTx(ctx, &sql.TxOptions{Isolation: sql.LevelRepeatableRead})
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	a, e := authorize(ctx, tx, h, c)
	if e != nil {
		return out, e
	}
	if !a.all && !a.assigned {
		return out, access.Denied
	}
	where := `m.center=$1 AND ($2='' OR s.display_name ILIKE '%'||$2||'%' OR s.username ILIKE '%'||$2||'%') AND ` + relevantStudent + ` AND ($4::boolean OR ` + teacherStudent + `)`
	args := []any{c, q, a.ID, a.all}
	if e = tx.QueryRowContext(ctx, "SELECT count(*) FROM accounts s JOIN memberships m ON m.account_id=s.id WHERE "+where, args...).Scan(&out.Total); e != nil {
		return out, e
	}
	rows, e := tx.QueryContext(ctx, "SELECT s.username,s.display_name,m.active AND m.deleted_at IS NULL FROM accounts s JOIN memberships m ON m.account_id=s.id WHERE "+where+" ORDER BY s.display_name,s.id LIMIT 20 OFFSET $5", append(args, (p-1)*20)...)
	if e != nil {
		return out, e
	}
	defer rows.Close()
	for rows.Next() {
		var v Student
		var active bool
		if e = rows.Scan(&v.ID, &v.Title, &active); e != nil {
			return out, e
		}
		v.Detail = v.ID
		if !active {
			v.Detail += " · حساب غیرفعال"
		}
		v.Active = true
		out.Items = append(out.Items, v)
	}
	return out, rows.Err()
}
func clip(q Query, a scope) Query {
	if a.StartsOn != "" && q.StartsOn < a.StartsOn {
		q.StartsOn = a.StartsOn
	}
	if a.EndsOn != "" && q.EndsOn > a.EndsOn {
		q.EndsOn = a.EndsOn
	}
	return q
}

// All course scopes use the same parameter positions as attendance and learning.
const courseAllowed = `($4::boolean=false OR ` + assignedCourse + `)`

func courseSQL() string {
	return `SELECT o.id,o.title,k.title,y.title,cat.modules FROM education_offerings o JOIN education_classes k ON k.center=o.center AND k.id=o.class_id JOIN education_years y ON y.center=o.center AND y.id=o.year_id JOIN education_catalog cat ON cat.center=o.center AND cat.id=o.course_id WHERE o.center=$1 AND ` + courseAllowed + ` AND (` + `($7::boolean AND EXISTS(SELECT FROM calendar_published_sessions s JOIN calendar_published_students st ON st.center=s.center AND st.session_id=s.id WHERE s.center=o.center AND s.offering_id=o.id AND st.account_id=$2 AND s.session_date BETWEEN $5::date AND $6::date)) OR ($8::boolean AND EXISTS(SELECT FROM learning_activities la JOIN learning_audience au ON au.center=la.center AND au.activity_id=la.id WHERE la.center=o.center AND la.offering_id=o.id AND au.account_id=$2 AND la.state IN('published','cancelled') AND la.opens_at<=now() AND la.audience_on BETWEEN $5::date AND $6::date)))`
}
func (s Postgres) Courses(ctx context.Context, h []byte, c, student string, family bool, q Query, p int) (Page[Course], error) {
	out := Page[Course]{Items: []Course{}, Page: p, PageSize: 20}
	tx, e := s.DB.BeginTx(ctx, &sql.TxOptions{Isolation: sql.LevelRepeatableRead})
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	a, e := resolve(ctx, tx, h, c, student, family)
	if e != nil {
		return out, e
	}
	if !a.Attendance && !a.Learning {
		return out, access.Denied
	}
	q = clip(q, a)
	if q.StartsOn > q.EndsOn {
		return out, nil
	}
	args := []any{c, a.ID, a.ActorID, a.Assigned, q.StartsOn, q.EndsOn, a.Attendance, a.Learning}
	query := courseSQL() + ` AND ($9='' OR o.title ILIKE '%'||$9||'%' OR k.title ILIKE '%'||$9||'%' OR o.id::text=$9) AND ($10='' OR o.year_id::text=$10) AND ($11='' OR o.class_id::text=$11)`
	args = append(args, q.Search, q.YearID, q.ClassID)
	if e = tx.QueryRowContext(ctx, "SELECT count(*) FROM ("+query+")courses", args...).Scan(&out.Total); e != nil {
		return out, e
	}
	rows, e := tx.QueryContext(ctx, query+" ORDER BY y.starts_on DESC,o.title,o.id LIMIT 20 OFFSET $12", append(args, (p-1)*20)...)
	if e != nil {
		return out, e
	}
	defer rows.Close()
	for rows.Next() {
		var v Course
		var raw []byte
		if e = rows.Scan(&v.ID, &v.Title, &v.ClassTitle, &v.YearTitle, &raw); e != nil {
			return out, e
		}
		if e = json.Unmarshal(raw, &v.Modules); e != nil {
			return out, e
		}
		v.Active = true
		v.Detail = v.ClassTitle + " · " + v.YearTitle
		out.Items = append(out.Items, v)
	}
	return out, rows.Err()
}
func timestamp() string { return time.Now().UTC().Format(time.RFC3339) }
