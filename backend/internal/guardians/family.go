package guardians

import (
	"arezo/internal/access"
	"context"
	"database/sql"
	"errors"
)

const liveFamily = `l.center=$1 AND l.guardian_id=$2 AND l.active AND l.deleted_at IS NULL AND sm.active AND sm.deleted_at IS NULL AND (now() AT TIME ZONE c.timezone)::date BETWEEN l.starts_on AND l.ends_on`

type authority struct {
	StudentID                                  int64
	Student, Name, StartsOn, EndsOn, KindTitle string
	Scopes                                     Scopes
}

func requireChild(ctx context.Context, tx *sql.Tx, c string, actor access.Actor, student string) (authority, error) {
	var a authority
	e := tx.QueryRowContext(ctx, `SELECT l.student_id,s.username,s.display_name,l.starts_on::text,l.ends_on::text,l.view_enrollment,l.view_classes,l.view_units,l.view_attendance,l.view_learning,k.title FROM guardian_links l JOIN guardian_relationship_kinds k ON k.code=l.kind JOIN accounts s ON s.id=l.student_id JOIN centers c ON c.slug=l.center JOIN memberships sm ON sm.account_id=l.student_id AND sm.center=l.center WHERE `+liveFamily+` AND s.username=$3 FOR SHARE OF l,sm`, c, actor.ID, student).Scan(&a.StudentID, &a.Student, &a.Name, &a.StartsOn, &a.EndsOn, &a.Scopes.Enrollment, &a.Scopes.Classes, &a.Scopes.Units, &a.Scopes.Attendance, &a.Scopes.Learning, &a.KindTitle)
	if errors.Is(e, sql.ErrNoRows) {
		return a, access.Denied
	}
	return a, e
}
func (s Postgres) Children(ctx context.Context, h []byte, c string, q Query) (Page[Child], error) {
	out := Page[Child]{Items: []Child{}, Page: q.Page, PageSize: 20}
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	actor, e := familyActor(ctx, tx, h, c)
	if e != nil {
		return out, e
	}
	filter := ` FROM guardian_links l JOIN accounts s ON s.id=l.student_id JOIN centers c ON c.slug=l.center JOIN memberships sm ON sm.account_id=l.student_id AND sm.center=l.center JOIN guardian_relationship_kinds k ON k.code=l.kind WHERE ` + liveFamily + ` AND ($3='' OR strpos(translate(s.display_name||' '||s.username,'يك','یک'),$3)>0)`
	if e = tx.QueryRowContext(ctx, "SELECT count(*)"+filter, c, actor.ID, q.Search).Scan(&out.Total); e != nil {
		return out, e
	}
	rows, e := tx.QueryContext(ctx, `SELECT s.username,s.display_name,k.title,l.starts_on::text,l.ends_on::text,l.view_enrollment,l.view_classes,l.view_units,l.view_attendance,l.view_learning`+filter+" ORDER BY s.display_name,s.id LIMIT 20 OFFSET $4", c, actor.ID, q.Search, (q.Page-1)*20)
	if e != nil {
		return out, e
	}
	defer rows.Close()
	for rows.Next() {
		var v Child
		if e = rows.Scan(&v.Student, &v.Name, &v.KindTitle, &v.StartsOn, &v.EndsOn, &v.Scopes.Enrollment, &v.Scopes.Classes, &v.Scopes.Units, &v.Scopes.Attendance, &v.Scopes.Learning); e != nil {
			return out, e
		}
		out.Items = append(out.Items, v)
	}
	return out, rows.Err()
}
func (s Postgres) Annuals(ctx context.Context, h []byte, c, student string, page int) (Page[Annual], error) {
	out := Page[Annual]{Items: []Annual{}, Page: page, PageSize: 20}
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	actor, e := familyActor(ctx, tx, h, c)
	if e != nil {
		return out, e
	}
	a, e := requireChild(ctx, tx, c, actor, student)
	if e != nil {
		return out, e
	}
	filter := ` FROM student_enrollments e JOIN education_years y ON y.center=e.center AND y.id=e.year_id WHERE e.center=$1 AND e.account_id=$2 AND e.deleted_at IS NULL AND y.deleted_at IS NULL AND e.starts_on<=$4::date AND e.ends_on>=$3::date`
	if e = tx.QueryRowContext(ctx, "SELECT count(*)"+filter, c, a.StudentID, a.StartsOn, a.EndsOn).Scan(&out.Total); e != nil {
		return out, e
	}
	rows, e := tx.QueryContext(ctx, "SELECT e.id,y.title,greatest(e.starts_on,$3::date)::text,least(e.ends_on,$4::date)::text"+filter+" ORDER BY y.starts_on DESC,e.id LIMIT 20 OFFSET $5", c, a.StudentID, a.StartsOn, a.EndsOn, (page-1)*20)
	if e != nil {
		return out, e
	}
	defer rows.Close()
	for rows.Next() {
		var v Annual
		if e = rows.Scan(&v.ID, &v.YearTitle, &v.StartsOn, &v.EndsOn); e != nil {
			return out, e
		}
		out.Items = append(out.Items, v)
	}
	return out, rows.Err()
}
func (s Postgres) ChildRecord(ctx context.Context, h []byte, c, student, id string) (ChildRecord, error) {
	out := ChildRecord{Classes: []Activity{}, Units: []Activity{}}
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	actor, e := familyActor(ctx, tx, h, c)
	if e != nil {
		return out, e
	}
	a, e := requireChild(ctx, tx, c, actor, student)
	if e != nil {
		return out, e
	}
	out.Student = a.Student
	out.Name = a.Name
	out.Scopes = a.Scopes
	e = tx.QueryRowContext(ctx, `SELECT e.id,y.title,greatest(e.starts_on,$4::date)::text,least(e.ends_on,$5::date)::text FROM student_enrollments e JOIN education_years y ON y.center=e.center AND y.id=e.year_id WHERE e.center=$1 AND e.id::text=$2 AND e.account_id=$3 AND e.deleted_at IS NULL AND y.deleted_at IS NULL AND e.starts_on<=$5::date AND e.ends_on>=$4::date FOR SHARE OF e`, c, id, a.StudentID, a.StartsOn, a.EndsOn).Scan(&out.Annual.ID, &out.Annual.YearTitle, &out.Annual.StartsOn, &out.Annual.EndsOn)
	if e != nil {
		return out, mapError(e)
	}
	if a.Scopes.Enrollment {
		out.Education = &Education{}
		e = tx.QueryRowContext(ctx, `SELECT t.title,g.title FROM student_enrollments e JOIN education_catalog t ON t.center=e.center AND t.id=e.track_id JOIN education_catalog g ON g.center=e.center AND g.id=e.grade_id WHERE e.center=$1 AND e.id::text=$2`, c, id).Scan(&out.Education.TrackTitle, &out.Education.GradeTitle)
		if e != nil {
			return out, e
		}
	}
	if a.Scopes.Classes {
		out.Classes, e = activities(ctx, tx, c, id, out.Annual.StartsOn, out.Annual.EndsOn, false)
		if e != nil {
			return out, e
		}
	}
	if a.Scopes.Units {
		out.Units, e = activities(ctx, tx, c, id, out.Annual.StartsOn, out.Annual.EndsOn, true)
		if e != nil {
			return out, e
		}
	}
	return out, nil
}
func activities(ctx context.Context, tx *sql.Tx, c, id, start, end string, units bool) ([]Activity, error) {
	out := []Activity{}
	query := `SELECT k.title,greatest(m.starts_on,$3::date)::text,least(m.ends_on,$4::date)::text FROM student_class_memberships m JOIN education_classes k ON k.center=m.center AND k.id=m.class_id WHERE m.center=$1 AND m.enrollment_id::text=$2 AND m.deleted_at IS NULL AND k.deleted_at IS NULL AND m.starts_on<=$4::date AND m.ends_on>=$3::date ORDER BY m.starts_on,k.title,m.id`
	if units {
		query = `SELECT o.title,greatest(u.starts_on,$3::date)::text,least(u.ends_on,$4::date)::text FROM student_unit_selections u JOIN education_offerings o ON o.center=u.center AND o.id=u.offering_id WHERE u.center=$1 AND u.enrollment_id::text=$2 AND u.deleted_at IS NULL AND o.deleted_at IS NULL AND u.starts_on<=$4::date AND u.ends_on>=$3::date ORDER BY u.starts_on,o.title,u.id`
	}
	rows, e := tx.QueryContext(ctx, query, c, id, start, end)
	if e != nil {
		return out, e
	}
	defer rows.Close()
	for rows.Next() {
		var v Activity
		if e = rows.Scan(&v.Title, &v.StartsOn, &v.EndsOn); e != nil {
			return out, e
		}
		out = append(out, v)
	}
	return out, rows.Err()
}

func (s Postgres) Child(ctx context.Context, h []byte, c, student string) (Child, error) {
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return Child{}, e
	}
	defer tx.Rollback()
	actor, e := familyActor(ctx, tx, h, c)
	if e != nil {
		return Child{}, e
	}
	a, e := requireChild(ctx, tx, c, actor, student)
	if e != nil {
		return Child{}, e
	}
	return Child{Student: a.Student, Name: a.Name, KindTitle: a.KindTitle, StartsOn: a.StartsOn, EndsOn: a.EndsOn, Scopes: a.Scopes}, nil
}

// FamilyAccess is the shared boundary for read-only modules; it never grants
// staff access and rechecks the live relationship in the caller's transaction.
type FamilyAuthority struct {
	AccountID                       int64
	Student, Name, StartsOn, EndsOn string
	Scopes                          Scopes
}

func FamilyAccess(ctx context.Context, tx *sql.Tx, h []byte, c, student string) (FamilyAuthority, error) {
	actor, e := familyActor(ctx, tx, h, c)
	if e != nil {
		return FamilyAuthority{}, e
	}
	a, e := requireChild(ctx, tx, c, actor, student)
	if e != nil {
		return FamilyAuthority{}, e
	}
	return FamilyAuthority{AccountID: a.StudentID, Student: a.Student, Name: a.Name, StartsOn: a.StartsOn, EndsOn: a.EndsOn, Scopes: a.Scopes}, nil
}
