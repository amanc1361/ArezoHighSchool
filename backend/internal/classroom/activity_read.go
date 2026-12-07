package classroom

import (
	"arezo/internal/access"
	"context"
	"database/sql"
	"time"
)

const activityColumns = `la.id,la.offering_id,COALESCE(la.session_id::text,''),la.title,la.body,la.kind,la.module_index,la.module_title,la.opens_at,la.due_at,la.timezone,la.max_score,la.weight,la.allow_late,la.state,la.revision,(SELECT count(*) FROM learning_audience au WHERE au.center=la.center AND au.activity_id=la.id),(SELECT count(DISTINCT account_id) FROM learning_submissions su WHERE su.center=la.center AND su.activity_id=la.id),(SELECT count(DISTINCT account_id) FROM learning_reviews r WHERE r.center=la.center AND r.activity_id=la.id),(SELECT count(DISTINCT account_id) FROM learning_reviews r WHERE r.center=la.center AND r.activity_id=la.id AND r.released_at IS NOT NULL)`

func scanActivity(row scanner, staff bool) (Activity, error) {
	v := Activity{}
	v.FileIDs = []string{}
	var opens, due time.Time
	e := row.Scan(&v.ID, &v.OfferingID, &v.SessionID, &v.Title, &v.Body, &v.Kind, &v.ModuleIndex, &v.ModuleTitle, &opens, &due, &v.Timezone, &v.MaxScore, &v.Weight, &v.AllowLate, &v.State, &v.Revision, &v.Students, &v.Submitted, &v.Graded, &v.Released)
	if e != nil {
		return v, e
	}
	zone, e := time.LoadLocation(v.Timezone)
	if e != nil {
		return v, e
	}
	v.OpensAt = opens.In(zone).Format("2006-01-02T15:04")
	v.DueAt = due.In(zone).Format("2006-01-02T15:04")
	v.CanSubmit = !staff && v.Kind == "assignment" && v.State == "published" && !time.Now().Before(opens) && (v.AllowLate || !time.Now().After(due))
	if !staff {
		v.Students = 0
		v.Submitted = 0
		v.Graded = 0
		v.Released = 0
	}
	return v, nil
}
func loadActivity(ctx context.Context, tx *sql.Tx, c, id string, a actor) (Activity, Course, error) {
	var off string
	e := tx.QueryRowContext(ctx, "SELECT offering_id FROM learning_activities WHERE center=$1 AND id::text=$2", c, id).Scan(&off)
	if e == sql.ErrNoRows {
		return Activity{}, Course{}, Missing
	}
	if e != nil {
		return Activity{}, Course{}, e
	}
	course, e := loadCourse(ctx, tx, c, off, a)
	if e != nil {
		return Activity{}, course, e
	}
	v, e := scanActivity(tx.QueryRowContext(ctx, "SELECT "+activityColumns+" FROM learning_activities la WHERE la.center=$1 AND la.id::text=$2", c, id), course.Staff)
	if e != nil {
		return v, course, e
	}
	if !course.Staff {
		var visible bool
		e = tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT FROM learning_activities la JOIN learning_audience au ON au.center=la.center AND au.activity_id=la.id WHERE la.center=$1 AND la.id::text=$2 AND au.account_id=$3 AND la.state IN('published','cancelled') AND la.opens_at<=now())", c, id, a.ID).Scan(&visible)
		if e != nil {
			return v, course, e
		}
		if !visible {
			return v, course, access.Denied
		}
		var released bool
		if e = tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT FROM learning_reviews WHERE center=$1 AND activity_id::text=$2 AND account_id=$3 AND released_at IS NOT NULL)", c, id, a.ID).Scan(&released); e != nil {
			return v, course, e
		}
		v.CanSubmit = v.CanSubmit && !released
	}
	rows, e := tx.QueryContext(ctx, "SELECT file_id FROM learning_activity_files WHERE center=$1 AND activity_id::text=$2 ORDER BY file_id", c, id)
	if e != nil {
		return v, course, e
	}
	for rows.Next() {
		var file string
		if e = rows.Scan(&file); e != nil {
			rows.Close()
			return v, course, e
		}
		v.FileIDs = append(v.FileIDs, file)
	}
	e = rows.Err()
	rows.Close()
	return v, course, e
}
func (s Postgres) Activities(ctx context.Context, h []byte, c, off, q, state string, p int) (Page[Activity], error) {
	out := Page[Activity]{Items: []Activity{}, Page: p, PageSize: 20}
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
	where := `la.center=$1 AND la.offering_id::text=$2 AND (($6='' AND la.state<>'deleted') OR ($6='deleted' AND $3::boolean AND la.state='deleted')) AND ($3::boolean OR (la.state IN('published','cancelled') AND la.opens_at<=now() AND EXISTS(SELECT FROM learning_audience au WHERE au.center=la.center AND au.activity_id=la.id AND au.account_id=$4))) AND ($5='' OR la.title ILIKE '%'||$5||'%')`
	args := []any{c, off, course.Staff, a.ID, q, state}
	if e = tx.QueryRowContext(ctx, "SELECT count(*) FROM learning_activities la WHERE "+where, args...).Scan(&out.Total); e != nil {
		return out, e
	}
	rows, e := tx.QueryContext(ctx, "SELECT "+activityColumns+" FROM learning_activities la WHERE "+where+" ORDER BY la.created_at DESC,la.id LIMIT 20 OFFSET $7", append(args, (p-1)*20)...)
	if e != nil {
		return out, e
	}
	defer rows.Close()
	for rows.Next() {
		v, e := scanActivity(rows, course.Staff)
		if e != nil {
			return out, e
		}
		out.Items = append(out.Items, v)
	}
	return out, rows.Err()
}
func fileRows(ctx context.Context, tx *sql.Tx, query string, args ...any) ([]File, error) {
	out := []File{}
	rows, e := tx.QueryContext(ctx, query, args...)
	if e != nil {
		return out, e
	}
	defer rows.Close()
	for rows.Next() {
		var v File
		if e = rows.Scan(&v.ID, &v.Name, &v.Mime, &v.Size); e != nil {
			return out, e
		}
		out = append(out, v)
	}
	return out, rows.Err()
}

const fileColumns = `f.id,f.name,f.mime,octet_length(f.data)`

func (s Postgres) Detail(ctx context.Context, h []byte, c, id, q string, p, ep int) (Detail, error) {
	out := Detail{Files: []File{}, Learners: Page[Learner]{Items: []Learner{}, Page: p, PageSize: 30}, Events: Page[Event]{Items: []Event{}, Page: ep, PageSize: 10}}
	tx, e := s.DB.BeginTx(ctx, &sql.TxOptions{Isolation: sql.LevelRepeatableRead})
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	a, e := authorize(ctx, tx, h, c)
	if e != nil {
		return out, e
	}
	out.Activity, out.Course, e = loadActivity(ctx, tx, c, id, a)
	if e != nil {
		return out, e
	}
	out.Files, e = fileRows(ctx, tx, "SELECT "+fileColumns+" FROM learning_activity_files af JOIN learning_files f ON f.center=af.center AND f.id=af.file_id WHERE af.center=$1 AND af.activity_id::text=$2 ORDER BY f.name", c, id)
	if e != nil {
		return out, e
	}
	source := ` FROM learning_audience au WHERE au.center=$1 AND au.activity_id::text=$2 AND ($3::boolean OR au.account_id=$4) AND ($5='' OR au.student_name ILIKE '%'||$5||'%')`
	args := []any{c, id, out.Course.Staff, a.ID, q}
	if e = tx.QueryRowContext(ctx, "SELECT count(*)"+source, args...).Scan(&out.Learners.Total); e != nil {
		return out, e
	}
	rows, e := tx.QueryContext(ctx, "SELECT au.account_id,au.student_name"+source+" ORDER BY au.student_name,au.account_id LIMIT 30 OFFSET $6", append(args, (p-1)*30)...)
	if e != nil {
		return out, e
	}
	for rows.Next() {
		var v Learner
		if e = rows.Scan(&v.AccountID, &v.Name); e != nil {
			rows.Close()
			return out, e
		}
		out.Learners.Items = append(out.Learners.Items, v)
	}
	e = rows.Err()
	rows.Close()
	if e != nil {
		return out, e
	}
	for i := range out.Learners.Items {
		v, e := learner(ctx, tx, c, id, out.Learners.Items[i].AccountID, out.Course.Staff)
		if e != nil {
			return out, e
		}
		out.Learners.Items[i] = v
	}
	if out.Course.Staff && out.Activity.State == "draft" {
		if e = tx.QueryRowContext(ctx, "SELECT count(*) FROM ("+eligibleSQL+") candidates", c, out.Course.ID, out.Activity.OpensAt[:10]).Scan(&out.Activity.Students); e != nil {
			return out, e
		}
	}
	if !out.Course.Staff {
		return out, nil
	}
	if e = tx.QueryRowContext(ctx, "SELECT count(*) FROM learning_events WHERE center=$1 AND activity_id::text=$2", c, id).Scan(&out.Events.Total); e != nil {
		return out, e
	}
	rows, e = tx.QueryContext(ctx, `SELECT e.id,a.display_name,e.action,e.reason,e.created_at FROM learning_events e JOIN accounts a ON a.id=e.actor_id WHERE e.center=$1 AND e.activity_id::text=$2 ORDER BY e.id DESC LIMIT 10 OFFSET $3`, c, id, (ep-1)*10)
	if e != nil {
		return out, e
	}
	defer rows.Close()
	for rows.Next() {
		var v Event
		var at time.Time
		if e = rows.Scan(&v.ID, &v.Actor, &v.Action, &v.Reason, &at); e != nil {
			return out, e
		}
		v.CreatedAt = at.Format(time.RFC3339)
		out.Events.Items = append(out.Events.Items, v)
	}
	return out, rows.Err()
}
func reviewRow(row scanner) (*Review, error) {
	v := Review{}
	var created time.Time
	var released sql.NullTime
	e := row.Scan(&v.Revision, &v.SubmissionVersion, &v.Status, &v.Score, &v.Feedback, &created, &released)
	if e == sql.ErrNoRows {
		return nil, nil
	}
	if e != nil {
		return nil, e
	}
	v.CreatedAt = created.Format(time.RFC3339)
	if released.Valid {
		v.ReleasedAt = released.Time.Format(time.RFC3339)
	}
	return &v, nil
}

const reviewColumns = `revision,submission_version,status,score,feedback,created_at,released_at`

func learner(ctx context.Context, tx *sql.Tx, c, id string, account int64, staff bool) (Learner, error) {
	v := Learner{AccountID: account}
	e := tx.QueryRowContext(ctx, "SELECT student_name FROM learning_audience WHERE center=$1 AND activity_id::text=$2 AND account_id=$3", c, id, account).Scan(&v.Name)
	if e == sql.ErrNoRows {
		return v, Missing
	}
	if e != nil {
		return v, e
	}
	var at sql.NullTime
	e = tx.QueryRowContext(ctx, "SELECT COALESCE(max(version),0),max(submitted_at),COALESCE(bool_or(late),false) FROM learning_submissions WHERE center=$1 AND activity_id::text=$2 AND account_id=$3", c, id, account).Scan(&v.SubmissionVersion, &at, &v.Late)
	if e != nil {
		return v, e
	}
	if at.Valid {
		v.SubmittedAt = at.Time.Format(time.RFC3339)
	}
	if staff {
		v.Review, e = reviewRow(tx.QueryRowContext(ctx, "SELECT "+reviewColumns+" FROM learning_reviews WHERE center=$1 AND activity_id::text=$2 AND account_id=$3 ORDER BY revision DESC LIMIT 1", c, id, account))
		if e != nil {
			return v, e
		}
	}
	v.PublishedReview, e = reviewRow(tx.QueryRowContext(ctx, "SELECT "+reviewColumns+" FROM learning_reviews WHERE center=$1 AND activity_id::text=$2 AND account_id=$3 AND released_at IS NOT NULL ORDER BY revision DESC LIMIT 1", c, id, account))
	return v, e
}
