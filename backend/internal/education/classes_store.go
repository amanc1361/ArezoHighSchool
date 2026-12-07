package education

import (
	"arezo/internal/access"
	"context"
	"database/sql"
)

func loadClass(ctx context.Context, tx *sql.Tx, c, id string) (ClassRecord, error) {
	var v ClassRecord
	e := tx.QueryRowContext(ctx, `SELECT x.id,x.year_id,x.track_id,t.title,x.grade_id,g.title,x.code,x.title,x.capacity,x.active,x.revision FROM education_classes x JOIN education_catalog t ON t.center=x.center AND t.id=x.track_id JOIN education_catalog g ON g.center=x.center AND g.id=x.grade_id WHERE x.deleted_at IS NULL AND x.center=$1 AND x.id::text=$2`, c, id).Scan(&v.ID, &v.YearID, &v.TrackID, &v.TrackTitle, &v.GradeID, &v.GradeTitle, &v.Code, &v.Title, &v.Capacity, &v.Active, &v.Revision)
	return v, mapError(e)
}
func (p Postgres) Classes(ctx context.Context, h []byte, c string, q Query) (Page[ClassRecord], error) {
	return planningRead(ctx, p, h, c, func(tx *sql.Tx) (Page[ClassRecord], error) {
		out := Page[ClassRecord]{Items: []ClassRecord{}, Page: q.Page, PageSize: 20}
		if _, e := loadYear(ctx, tx, c, q.YearID, ""); e != nil {
			return out, e
		}
		ids, total, e := planningIDs(ctx, tx, "education_classes", planningFilter+" AND x.year_id::text=$4", []any{c, q.Search, q.ID, q.YearID}, q.Page)
		out.Total = total
		if e != nil {
			return out, e
		}
		for _, id := range ids {
			v, e := loadClass(ctx, tx, c, id)
			if e != nil {
				return out, e
			}
			out.Items = append(out.Items, v)
		}
		return out, nil
	})
}
func (p Postgres) SaveClass(ctx context.Context, h []byte, c, id string, cmd Command[ClassRecord]) (ClassRecord, error) {
	return command(ctx, p, h, c, cmd.RequestID, struct {
		ID      string
		Command Command[ClassRecord]
	}{id, cmd}, func(tx *sql.Tx, a access.Actor) (ClassRecord, string, int, error) {
		v := cmd.Value
		revision, e := guardPlanningRevision(ctx, tx, "education_classes", c, id, cmd.ExpectedRevision)
		if e != nil {
			return v, id, 0, planningWriteError(e)
		}
		if _, e = requirePlanningYear(ctx, tx, c, v.YearID, v.Active); e != nil {
			return v, id, 0, planningWriteError(e)
		}
		if e = requireCatalog(ctx, tx, c, v.TrackID, "track", v.Active); e != nil {
			return v, id, 0, planningWriteError(e)
		}
		if e = requireCatalog(ctx, tx, c, v.GradeID, "grade", v.Active); e != nil {
			return v, id, 0, planningWriteError(e)
		}
		if id == "" {
			e = tx.QueryRowContext(ctx, "INSERT INTO education_classes(center,year_id,track_id,grade_id,code,title,capacity,active) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id", c, v.YearID, v.TrackID, v.GradeID, v.Code, v.Title, v.Capacity, v.Active).Scan(&id)
		} else {
			old, err := loadClass(ctx, tx, c, id)
			if err != nil {
				return v, id, 0, planningWriteError(err)
			}
			if old.YearID != v.YearID || old.TrackID != v.TrackID || old.GradeID != v.GradeID {
				return v, id, 0, rule("سال، رشته و پایهٔ کلاس موجود قابل تغییر نیستند. کلاس جدید تعریف کنید.")
			}
			var offered int
			e = tx.QueryRowContext(ctx, "SELECT coalesce(max(capacity),0) FROM education_offerings WHERE deleted_at IS NULL AND center=$1 AND class_id=$2 AND active", c, id).Scan(&offered)
			if e != nil {
				return v, id, 0, planningWriteError(e)
			}
			if offered > v.Capacity {
				return v, id, 0, rule("ظرفیت کلاس از ظرفیت یکی از ارائه‌های فعال کمتر می‌شود. ابتدا ظرفیت ارائه‌ها را اصلاح کنید.")
			}
			_, e = tx.ExecContext(ctx, "UPDATE education_classes SET code=$3,title=$4,capacity=$5,active=$6,revision=$7 WHERE center=$1 AND id=$2", c, id, v.Code, v.Title, v.Capacity, v.Active, revision)
		}
		if e != nil {
			return v, id, 0, planningWriteError(e)
		}
		v, e = loadClass(ctx, tx, c, id)
		return v, id, revision, e
	})
}
