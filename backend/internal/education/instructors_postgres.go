package education

import (
	"arezo/internal/access"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"github.com/lib/pq"
)

func teacher(ctx context.Context, tx *sql.Tx, c, user string) (int64, string, error) {
	var id int64
	var name string
	e := tx.QueryRowContext(ctx, "SELECT a.id,a.display_name FROM accounts a JOIN memberships m ON m.account_id=a.id WHERE m.center=$1 AND a.username=$2 AND m.deleted_at IS NULL AND m.active AND m.role='teacher' FOR SHARE OF m", c, user).Scan(&id, &name)
	return id, name, mapError(e)
}
func instructor(ctx context.Context, tx *sql.Tx, c, user, year string) (Instructor, error) {
	out := Instructor{Username: user, YearID: year, Courses: []Catalog{}, Availability: []WeeklyRange{}, Exceptions: []AvailabilityException{}}
	account, name, e := teacher(ctx, tx, c, user)
	if e != nil {
		return out, e
	}
	out.Name = name
	if e = tx.QueryRowContext(ctx, "SELECT timezone FROM centers WHERE slug=$1", c).Scan(&out.Timezone); e != nil {
		return out, e
	}
	var raw, exceptions []byte
	e = tx.QueryRowContext(ctx, `SELECT id,revision,daily_minutes,weekly_minutes,availability,exceptions FROM education_instructors WHERE deleted_at IS NULL AND center=$1 AND year_id::text=$2 AND account_id=$3`, c, year, account).Scan(&out.ID, &out.Revision, &out.DailyMinutes, &out.WeeklyMinutes, &raw, &exceptions)
	if errors.Is(e, sql.ErrNoRows) {
		var deleted bool
		if e = tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT FROM education_instructors WHERE center=$1 AND year_id::text=$2 AND account_id=$3 AND deleted_at IS NOT NULL)", c, year, account).Scan(&deleted); e != nil {
			return out, e
		}
		if deleted {
			return out, Missing
		}
		return out, nil
	}
	if e != nil {
		return out, e
	}
	if e = json.Unmarshal(raw, &out.Availability); e != nil {
		return out, e
	}
	if e = json.Unmarshal(exceptions, &out.Exceptions); e != nil {
		return out, e
	}
	rows, e := tx.QueryContext(ctx, `SELECT c.id,c.kind,c.code,c.title,c.active,c.revision,c.branch,c.course_type,coalesce(c.track_id::text,''),c.modules FROM education_instructor_courses ic JOIN education_catalog c ON c.center=ic.center AND c.id=ic.course_id WHERE ic.center=$1 AND ic.instructor_id=$2 ORDER BY c.title,c.id`, c, out.ID)
	if e != nil {
		return out, e
	}
	defer rows.Close()
	for rows.Next() {
		var v Catalog
		var modules []byte
		if e = rows.Scan(&v.ID, &v.Kind, &v.Code, &v.Title, &v.Active, &v.Revision, &v.Branch, &v.CourseType, &v.TrackID, &modules); e != nil {
			return out, e
		}
		if e = json.Unmarshal(modules, &v.Modules); e != nil {
			return out, e
		}
		out.Courses = append(out.Courses, v)
	}
	return out, rows.Err()
}
func (p Postgres) Instructor(ctx context.Context, h []byte, c, user, year string) (Instructor, error) {
	tx, e := p.DB.BeginTx(ctx, &sql.TxOptions{Isolation: sql.LevelRepeatableRead})
	if e != nil {
		return Instructor{}, e
	}
	defer tx.Rollback()
	if _, e = readActor(ctx, tx, h, c); e != nil {
		return Instructor{}, e
	}
	if _, e = loadYear(ctx, tx, c, year, ""); e != nil {
		return Instructor{}, e
	}
	out, e := instructor(ctx, tx, c, user, year)
	if e != nil {
		return out, e
	}
	out.Submission, e = availabilitySubmission(ctx, tx, c, year, user)
	return out, e
}
func (p Postgres) Instructors(ctx context.Context, h []byte, c string, q Query) (Page[InstructorSummary], error) {
	out := Page[InstructorSummary]{Items: []InstructorSummary{}, Page: q.Page, PageSize: 20}
	tx, e := p.DB.BeginTx(ctx, &sql.TxOptions{Isolation: sql.LevelRepeatableRead})
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	if _, e = readActor(ctx, tx, h, c); e != nil {
		return out, e
	}
	if _, e = loadYear(ctx, tx, c, q.YearID, ""); e != nil {
		return out, e
	}
	const filter = ` FROM accounts a JOIN memberships m ON m.account_id=a.id
 LEFT JOIN education_instructors i ON i.center=m.center AND i.account_id=m.account_id AND i.year_id=$2
 LEFT JOIN education_instructor_availability_submissions d ON d.center=m.center AND d.account_id=m.account_id AND d.year_id=$2
 WHERE m.center=$1 AND m.active AND m.deleted_at IS NULL AND m.role='teacher' AND ($3='' OR strpos(translate(a.display_name||' '||a.username,'يك','یک'),$3)>0)`
	if e = tx.QueryRowContext(ctx, "SELECT count(*)"+filter, c, q.YearID, q.Search).Scan(&out.Total); e != nil {
		return out, e
	}
	rows, e := tx.QueryContext(ctx, `SELECT coalesce(i.id::text,''),i.deleted_at IS NOT NULL,a.username,a.display_name,CASE WHEN i.deleted_at IS NULL THEN coalesce(i.revision,0) ELSE 0 END,coalesce(i.weekly_minutes,0),(SELECT count(*) FROM education_instructor_courses ic WHERE ic.center=i.center AND ic.instructor_id=i.id),coalesce((SELECT sum((v->>'end')::int-(v->>'start')::int) FROM jsonb_array_elements(i.availability)v),0),
 d.id IS NOT NULL AND NOT coalesce(i.deleted_at IS NULL AND d.ranges @> i.availability AND i.availability @> d.ranges,false)`+filter+" ORDER BY a.display_name,a.id LIMIT 20 OFFSET $4", c, q.YearID, q.Search, (q.Page-1)*20)
	if e != nil {
		return out, e
	}
	defer rows.Close()
	for rows.Next() {
		var v InstructorSummary
		if e = rows.Scan(&v.ID, &v.Deleted, &v.Username, &v.Name, &v.Revision, &v.WeeklyMinutes, &v.CourseCount, &v.AvailabilityMinutes, &v.AvailabilityNeedsReview); e != nil {
			return out, e
		}
		out.Items = append(out.Items, v)
	}
	return out, rows.Err()
}
func (p Postgres) SaveInstructor(ctx context.Context, h []byte, c, user string, cmd Command[InstructorInput]) (Instructor, error) {
	return command(ctx, p, h, c, cmd.RequestID, struct {
		Username string
		Command  Command[InstructorInput]
	}{user, cmd}, func(tx *sql.Tx, a access.Actor) (Instructor, string, int, error) {
		v := cmd.Value
		y, e := loadYear(ctx, tx, c, v.YearID, "FOR SHARE")
		if e != nil {
			return Instructor{}, "", 0, e
		}
		if !y.Active {
			return Instructor{}, "", 0, Invalid
		}
		account, _, e := teacher(ctx, tx, c, user)
		if e != nil {
			return Instructor{}, "", 0, e
		}
		// Different request IDs for the same teacher/year must still serialize creation.
		if _, e = tx.ExecContext(ctx, "SELECT pg_advisory_xact_lock(hashtext($1))", c+":"+v.YearID+":"+user); e != nil {
			return Instructor{}, "", 0, e
		}
		for _, exception := range v.Exceptions {
			if exception.Date < y.StartsOn || exception.Date > y.EndsOn {
				return Instructor{}, "", 0, Invalid
			}
		}
		for _, id := range v.CourseIDs {
			var active bool
			e = tx.QueryRowContext(ctx, "SELECT active FROM education_catalog WHERE deleted_at IS NULL AND center=$1 AND id::text=$2 AND kind='course' FOR SHARE", c, id).Scan(&active)
			if e != nil {
				return Instructor{}, "", 0, mapError(e)
			}
			if !active {
				return Instructor{}, "", 0, Invalid
			}
		}
		old, e := instructor(ctx, tx, c, user, v.YearID)
		if e != nil {
			return old, "", 0, e
		}
		if old.Revision != cmd.ExpectedRevision {
			return old, old.ID, 0, Conflict
		}
		raw, _ := json.Marshal(v.Availability)
		if v.Exceptions == nil {
			v.Exceptions = []AvailabilityException{}
		}
		exceptions, _ := json.Marshal(v.Exceptions)
		id := old.ID
		if id == "" {
			e = tx.QueryRowContext(ctx, `INSERT INTO education_instructors(center,year_id,account_id,daily_minutes,weekly_minutes,availability,exceptions) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id`, c, v.YearID, account, v.DailyMinutes, v.WeeklyMinutes, string(raw), string(exceptions)).Scan(&id)
		} else {
			_, e = tx.ExecContext(ctx, `UPDATE education_instructors SET revision=revision+1,daily_minutes=$3,weekly_minutes=$4,availability=$5,exceptions=$6,updated_at=now() WHERE center=$1 AND id=$2`, c, id, v.DailyMinutes, v.WeeklyMinutes, string(raw), string(exceptions))
		}
		if e != nil {
			return Instructor{}, id, 0, e
		}
		if _, e = tx.ExecContext(ctx, "DELETE FROM education_instructor_courses WHERE center=$1 AND instructor_id=$2", c, id); e != nil {
			return Instructor{}, id, 0, e
		}
		_, e = tx.ExecContext(ctx, "INSERT INTO education_instructor_courses(center,instructor_id,course_id) SELECT $1,$2,id::uuid FROM unnest($3::text[])id", c, id, pq.Array(v.CourseIDs))
		if e != nil {
			return Instructor{}, id, 0, e
		}
		out, e := instructor(ctx, tx, c, user, v.YearID)
		return out, id, out.Revision, e
	})
}
