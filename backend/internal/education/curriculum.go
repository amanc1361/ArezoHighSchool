package education

import (
	"arezo/internal/access"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"github.com/lib/pq"
)

const curriculumColumns = `x.id,x.year_id,x.course_id,x.track_id,x.grade_id,x.theory_minutes,x.practical_minutes,x.session_minutes,x.requirements,x.active,x.revision,
(SELECT title FROM education_catalog WHERE deleted_at IS NULL AND center=x.center AND id=x.course_id),
(SELECT title FROM education_catalog WHERE deleted_at IS NULL AND center=x.center AND id=x.track_id),
(SELECT title FROM education_catalog WHERE deleted_at IS NULL AND center=x.center AND id=x.grade_id)`

type scanner interface{ Scan(...any) error }

func scanCurriculum(row scanner) (Curriculum, error) {
	var v Curriculum
	var sessions pq.Int64Array
	e := row.Scan(&v.ID, &v.YearID, &v.CourseID, &v.TrackID, &v.GradeID, &v.TheoryMinutes, &v.PracticalMinutes, &sessions, &v.Requirements, &v.Active, &v.Revision, &v.CourseTitle, &v.TrackTitle, &v.GradeTitle)
	v.SessionMinutes = []int{}
	for _, n := range sessions {
		v.SessionMinutes = append(v.SessionMinutes, int(n))
	}
	return v, e
}
func (p Postgres) Curriculum(ctx context.Context, h []byte, c string, q Query) (Page[Curriculum], error) {
	out := Page[Curriculum]{Items: []Curriculum{}, Page: q.Page, PageSize: 20}
	tx, e := p.DB.BeginTx(ctx, nil)
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	if _, e = readActor(ctx, tx, h, c); e != nil {
		return out, e
	}
	const filter = ` FROM education_curriculum x JOIN education_catalog c ON c.center=x.center AND c.id=x.course_id JOIN education_catalog t ON t.center=x.center AND t.id=x.track_id JOIN education_catalog g ON g.center=x.center AND g.id=x.grade_id WHERE x.deleted_at IS NULL AND x.center=$1 AND x.year_id::text=$2 AND ($3='' OR strpos(translate(c.title||' '||t.title||' '||g.title,'يك','یک'),$3)>0)`
	if e = tx.QueryRowContext(ctx, "SELECT count(*)"+filter, c, q.YearID, q.Search).Scan(&out.Total); e != nil {
		return out, e
	}
	rows, e := tx.QueryContext(ctx, "SELECT "+curriculumColumns+filter+" ORDER BY c.title,t.title,g.title,x.id LIMIT 20 OFFSET $4", c, q.YearID, q.Search, (q.Page-1)*20)
	if e != nil {
		return out, e
	}
	defer rows.Close()
	for rows.Next() {
		v, e := scanCurriculum(rows)
		if e != nil {
			return out, e
		}
		out.Items = append(out.Items, v)
	}
	return out, rows.Err()
}
func activeReferences(ctx context.Context, tx *sql.Tx, c string, v Curriculum) error {
	for _, ref := range []struct{ id, kind string }{{v.CourseID, "course"}, {v.TrackID, "track"}, {v.GradeID, "grade"}} {
		var active bool
		e := tx.QueryRowContext(ctx, "SELECT active FROM education_catalog WHERE deleted_at IS NULL AND center=$1 AND id::text=$2 AND kind=$3 FOR SHARE", c, ref.id, ref.kind).Scan(&active)
		if e != nil {
			return mapError(e)
		}
		if !active && v.Active {
			return Invalid
		}
	}
	return nil
}
func insertCurriculum(ctx context.Context, tx *sql.Tx, c string, v Curriculum) (Curriculum, error) {
	v.Revision = 1
	e := tx.QueryRowContext(ctx, `INSERT INTO education_curriculum(center,year_id,course_id,track_id,grade_id,theory_minutes,practical_minutes,session_minutes,requirements,active) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`, c, v.YearID, v.CourseID, v.TrackID, v.GradeID, v.TheoryMinutes, v.PracticalMinutes, pq.Array(v.SessionMinutes), v.Requirements, v.Active).Scan(&v.ID)
	return v, e
}
func (p Postgres) SaveCurriculum(ctx context.Context, h []byte, c, id string, cmd Command[Curriculum]) (Curriculum, error) {
	return command(ctx, p, h, c, cmd.RequestID, struct {
		ID      string
		Command Command[Curriculum]
	}{id, cmd}, func(tx *sql.Tx, a access.Actor) (Curriculum, string, int, error) {
		v := cmd.Value
		v.ID = id
		v.CourseTitle = ""
		v.TrackTitle = ""
		v.GradeTitle = ""
		y, e := loadYear(ctx, tx, c, v.YearID, "FOR UPDATE")
		if e != nil {
			return v, id, 0, e
		}
		if !y.Active {
			return v, id, 0, Invalid
		}
		if e = activeReferences(ctx, tx, c, v); e != nil {
			return v, id, 0, e
		}
		if id == "" {
			v, e = insertCurriculum(ctx, tx, c, v)
			return v, v.ID, v.Revision, e
		}
		old, e := scanCurriculum(tx.QueryRowContext(ctx, "SELECT "+curriculumColumns+" FROM education_curriculum x WHERE x.deleted_at IS NULL AND x.center=$1 AND x.id::text=$2 FOR UPDATE OF x", c, id))
		if e != nil {
			return v, id, 0, e
		}
		if old.Revision != cmd.ExpectedRevision || old.YearID != v.YearID || old.CourseID != v.CourseID || old.TrackID != v.TrackID || old.GradeID != v.GradeID {
			return v, id, 0, Conflict
		}
		v.Revision = old.Revision + 1
		_, e = tx.ExecContext(ctx, "UPDATE education_curriculum SET theory_minutes=$3,practical_minutes=$4,session_minutes=$5,requirements=$6,active=$7,revision=$8 WHERE center=$1 AND id::text=$2", c, id, v.TheoryMinutes, v.PracticalMinutes, pq.Array(v.SessionMinutes), v.Requirements, v.Active, v.Revision)
		return v, id, v.Revision, e
	})
}
func previewCopy(ctx context.Context, tx *sql.Tx, c, source, target string) (CopyPreview, error) {
	out := CopyPreview{SourceID: source, TargetID: target, Items: []Curriculum{}, Blockers: []string{}}
	// Serialize all curriculum mutations through year locks, in a consistent order.
	ids := []string{source, target}
	if ids[0] > ids[1] {
		ids[0], ids[1] = ids[1], ids[0]
	}
	years := map[string]Year{}
	for _, id := range ids {
		y, e := loadYear(ctx, tx, c, id, "FOR UPDATE")
		if e != nil {
			return out, e
		}
		years[id] = y
	}
	if !years[target].Active {
		out.Blockers = append(out.Blockers, "سال مقصد غیرفعال است.")
	}
	if years[source].UnitMinutes != years[target].UnitMinutes {
		out.Blockers = append(out.Blockers, "معادل دقیقهٔ ساعت آموزشی مبدأ و مقصد باید یکسان باشد.")
	}
	var count int
	if e := tx.QueryRowContext(ctx, "SELECT count(*) FROM education_curriculum WHERE deleted_at IS NULL AND center=$1 AND year_id::text=$2", c, target).Scan(&count); e != nil {
		return out, e
	}
	if count > 0 {
		out.Blockers = append(out.Blockers, "مقصد برنامهٔ درسی دارد. برای حفظ اطلاعات، کپی روی آن انجام نمی‌شود.")
	}
	rows, e := tx.QueryContext(ctx, "SELECT "+curriculumColumns+" FROM education_curriculum x WHERE x.deleted_at IS NULL AND x.center=$1 AND x.year_id::text=$2 AND x.active ORDER BY x.id", c, source)
	if e != nil {
		return out, e
	}
	for rows.Next() {
		v, e := scanCurriculum(rows)
		if e != nil {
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
	if len(out.Items) == 0 {
		out.Blockers = append(out.Blockers, "برنامهٔ فعالی در سال مبدأ وجود ندارد.")
	}
	for _, v := range out.Items {
		if e = activeReferences(ctx, tx, c, v); e != nil {
			if e != Invalid && e != Missing {
				return out, e
			}
			out.Blockers = append(out.Blockers, "یکی از درس‌ها، رشته‌ها یا پایه‌های مبدأ غیرفعال یا نامعتبر است.")
			break
		}
	}
	raw, _ := json.Marshal(struct {
		Preview     CopyPreview
		Years       map[string]Year
		TargetCount int
	}{out, years, count})
	sum := sha256.Sum256(raw)
	out.Token = hex.EncodeToString(sum[:])
	return out, nil
}
func (p Postgres) PreviewCopy(ctx context.Context, h []byte, c, source, target string) (CopyPreview, error) {
	tx, e := p.DB.BeginTx(ctx, nil)
	if e != nil {
		return CopyPreview{}, e
	}
	defer tx.Rollback()
	if _, e = access.Require(ctx, tx, h, c, "education.manage"); e != nil {
		return CopyPreview{}, e
	}
	return previewCopy(ctx, tx, c, source, target)
}
func (p Postgres) Copy(ctx context.Context, h []byte, c string, cmd CopyCommand) (CopyResult, error) {
	return command(ctx, p, h, c, cmd.RequestID, cmd, func(tx *sql.Tx, a access.Actor) (CopyResult, string, int, error) {
		preview, e := previewCopy(ctx, tx, c, cmd.SourceID, cmd.TargetID)
		if e != nil {
			return CopyResult{}, cmd.TargetID, 0, e
		}
		if preview.Token != cmd.Token || len(preview.Blockers) > 0 {
			return CopyResult{}, cmd.TargetID, 0, Conflict
		}
		for _, v := range preview.Items {
			v.YearID = cmd.TargetID
			if _, e = insertCurriculum(ctx, tx, c, v); e != nil {
				return CopyResult{}, cmd.TargetID, 0, e
			}
		}
		var revision int
		e = tx.QueryRowContext(ctx, "UPDATE education_years SET revision=revision+1 WHERE center=$1 AND id::text=$2 RETURNING revision", c, cmd.TargetID).Scan(&revision)
		return CopyResult{Count: len(preview.Items)}, cmd.TargetID, revision, e
	})
}
