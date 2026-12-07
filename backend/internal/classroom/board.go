package classroom

import (
	"arezo/internal/access"
	"context"
	"database/sql"
	"errors"
)

func (s Postgres) Board(ctx context.Context, h []byte, c, off string, module int, q string, p int) (Page[BoardRow], error) {
	out := Page[BoardRow]{Items: []BoardRow{}, Page: p, PageSize: 30}
	tx, e := s.DB.BeginTx(ctx, &sql.TxOptions{Isolation: sql.LevelRepeatableRead})
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	a, e := authorize(ctx, tx, h, c)
	if e != nil {
		return out, e
	}
	course, e := loadCourse(ctx, tx, c, off, a)
	if e != nil {
		return out, e
	}
	source := `WITH audience AS(SELECT DISTINCT ON(au.account_id) au.account_id,au.student_name FROM learning_audience au JOIN learning_activities la ON la.center=au.center AND la.id=au.activity_id WHERE la.center=$1 AND la.offering_id::text=$2 AND la.state='published' AND la.opens_at<=now() AND ($3::boolean OR au.account_id=$4) AND ($5=0 OR la.module_index=$5) ORDER BY au.account_id,la.created_at DESC) `
	args := []any{c, off, course.Staff, a.ID, module, q}
	where := `WHERE ($6='' OR student_name ILIKE '%'||$6||'%')`
	if e = tx.QueryRowContext(ctx, source+"SELECT count(*) FROM audience "+where, args...).Scan(&out.Total); e != nil {
		return out, e
	}
	rows, e := tx.QueryContext(ctx, source+"SELECT account_id,student_name FROM audience "+where+" ORDER BY student_name,account_id LIMIT 30 OFFSET $7", append(args, (p-1)*30)...)
	if e != nil {
		return out, e
	}
	for rows.Next() {
		var v BoardRow
		if e = rows.Scan(&v.AccountID, &v.Name); e != nil {
			rows.Close()
			return out, e
		}
		out.Items = append(out.Items, v)
	}
	e = rows.Err()
	rows.Close()
	if e != nil {
		return out, e
	}
	for i := range out.Items {
		v := &out.Items[i]
		e = tx.QueryRowContext(ctx, `SELECT count(*) FILTER(WHERE r.status='scored'),count(*) FILTER(WHERE r.status IS NULL),count(*) FILTER(WHERE r.status='exempt'),round(sum(r.score::numeric/la.max_score*2000*la.weight) FILTER(WHERE r.status='scored')/NULLIF(sum(la.weight) FILTER(WHERE r.status='scored'),0))::int FROM learning_audience au JOIN learning_activities la ON la.center=au.center AND la.id=au.activity_id LEFT JOIN LATERAL(SELECT status,score FROM learning_reviews WHERE center=la.center AND activity_id=la.id AND account_id=au.account_id AND released_at IS NOT NULL ORDER BY revision DESC LIMIT 1)r ON true WHERE la.center=$1 AND la.offering_id::text=$2 AND au.account_id=$3 AND la.state='published' AND la.opens_at<=now() AND ($4=0 OR la.module_index=$4)`, c, off, v.AccountID, module).Scan(&v.Evaluated, &v.Pending, &v.Exempt, &v.WeightedScore)
		if e != nil {
			return out, e
		}
	}
	return out, nil
}
func (s Postgres) Sessions(ctx context.Context, h []byte, c, off string, p int) (Page[Lesson], error) {
	out := Page[Lesson]{Items: []Lesson{}, Page: p, PageSize: 20}
	tx, e := s.DB.BeginTx(ctx, &sql.TxOptions{Isolation: sql.LevelRepeatableRead})
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	a, e := authorize(ctx, tx, h, c)
	if e != nil {
		return out, e
	}
	course, e := loadCourse(ctx, tx, c, off, a)
	if e != nil {
		return out, e
	}
	where := `s.center=$1 AND s.offering_id::text=$2 AND ($3::boolean OR EXISTS(SELECT FROM calendar_published_students ps WHERE ps.center=s.center AND ps.session_id=s.id AND ps.account_id=$4))`
	if e = tx.QueryRowContext(ctx, "SELECT count(*) FROM calendar_published_sessions s WHERE "+where, c, off, course.Staff, a.ID).Scan(&out.Total); e != nil {
		return out, e
	}
	rows, e := tx.QueryContext(ctx, `SELECT s.id,s.session_date::text,s.start_minute,s.end_minute,s.state,COALESCE((SELECT action FROM calendar_session_changes ch WHERE ch.center=s.center AND ch.replacement_id=s.id),'') FROM calendar_published_sessions s WHERE `+where+` ORDER BY abs(s.session_date-(now() AT TIME ZONE (SELECT timezone FROM centers WHERE slug=s.center))::date),s.session_date DESC,s.start_minute,s.id LIMIT 20 OFFSET $5`, c, off, course.Staff, a.ID, (p-1)*20)
	if e != nil {
		return out, e
	}
	defer rows.Close()
	for rows.Next() {
		var v Lesson
		if e = rows.Scan(&v.ID, &v.Date, &v.StartMinute, &v.EndMinute, &v.State, &v.ChangeKind); e != nil {
			return out, e
		}
		out.Items = append(out.Items, v)
	}
	e = rows.Err()
	rows.Close()
	if e != nil {
		return out, e
	}
	for i := range out.Items {
		v := &out.Items[i]
		var permitted bool
		if _, err := accessAttendance(ctx, tx, h, c, v.ID); err == nil {
			permitted = true
		} else if !errors.Is(err, access.Denied) {
			return out, err
		}
		v.CanAttend = permitted
	}
	return out, nil
}
func accessAttendance(ctx context.Context, tx *sql.Tx, h []byte, c, id string) (bool, error) {
	for _, code := range []string{"attendance.view", "attendance.manage", "attendance.reopen"} {
		if _, e := access.Require(ctx, tx, h, c, code); e == nil {
			return true, nil
		} else if !errors.Is(e, access.Denied) {
			return false, e
		}
	}
	a, e := access.Require(ctx, tx, h, c, "attendance.record")
	if e != nil {
		return false, e
	}
	var assigned bool
	e = tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT FROM calendar_published_instructors WHERE center=$1 AND session_id::text=$2 AND account_id=$3)", c, id, a.ID).Scan(&assigned)
	if !assigned && e == nil {
		return false, access.Denied
	}
	return assigned, e
}
