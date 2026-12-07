package education

import (
	"arezo/internal/access"
	"context"
	"database/sql"
	"github.com/lib/pq"
)

func loadOffering(ctx context.Context, tx *sql.Tx, c, id string) (Offering, error) {
	v := Offering{Instructors: []PlanningOption{}, Equipment: []StockItem{}, SessionMinutes: []int{}, Blockers: []string{}}
	var sessions pq.Int64Array
	e := tx.QueryRowContext(ctx, `SELECT x.id,x.year_id,x.period_id,p.title,x.class_id,k.title,x.course_id,d.title,x.title,x.capacity,x.theory_minutes,x.practical_minutes,x.session_minutes,x.space_kind_id,t.title,x.preferred_space_id,s.title,x.active,x.revision FROM education_offerings x JOIN education_periods p ON p.center=x.center AND p.id=x.period_id JOIN education_classes k ON k.center=x.center AND k.id=x.class_id JOIN education_catalog d ON d.center=x.center AND d.id=x.course_id JOIN education_resource_definitions t ON t.center=x.center AND t.id=x.space_kind_id JOIN education_spaces s ON s.center=x.center AND s.id=x.preferred_space_id WHERE x.deleted_at IS NULL AND x.center=$1 AND x.id::text=$2`, c, id).Scan(&v.ID, &v.YearID, &v.PeriodID, &v.PeriodTitle, &v.ClassID, &v.ClassTitle, &v.CourseID, &v.CourseTitle, &v.Title, &v.Capacity, &v.TheoryMinutes, &v.PracticalMinutes, &sessions, &v.SpaceKindID, &v.SpaceKindTitle, &v.SpaceID, &v.SpaceTitle, &v.Active, &v.Revision)
	if e != nil {
		return v, mapError(e)
	}
	for _, n := range sessions {
		v.SessionMinutes = append(v.SessionMinutes, int(n))
	}
	v.Equipment, e = loadStock(ctx, tx, c, id, "offering")
	if e != nil {
		return v, e
	}
	rows, e := tx.QueryContext(ctx, `SELECT i.id,a.display_name,a.username,m.active AND m.role='teacher' FROM education_offering_instructors oi JOIN education_instructors i ON i.center=oi.center AND i.id=oi.instructor_id JOIN accounts a ON a.id=i.account_id JOIN memberships m ON m.account_id=i.account_id AND m.center=i.center WHERE oi.center=$1 AND oi.offering_id=$2 ORDER BY a.display_name,a.id`, c, id)
	if e != nil {
		return v, e
	}
	for rows.Next() {
		var option PlanningOption
		if e = rows.Scan(&option.ID, &option.Title, &option.Detail, &option.Active); e != nil {
			rows.Close()
			return v, e
		}
		v.Instructors = append(v.Instructors, option)
	}
	e = rows.Err()
	rows.Close()
	if e != nil {
		return v, e
	}
	space, e := loadSpace(ctx, tx, c, v.SpaceID)
	if e != nil {
		return v, e
	}
	v.Blockers = checkSpaceRecord(space, SpaceNeed{KindID: v.SpaceKindID, Capacity: v.Capacity, Equipment: v.Equipment}).Blockers
	var valid bool
	e = tx.QueryRowContext(ctx, `SELECT y.active AND k.active AND d.active AND t.active AND d.track_id=k.track_id FROM education_years y JOIN education_classes k ON k.center=y.center AND k.id=$3 JOIN education_catalog d ON d.center=y.center AND d.id=$4 JOIN education_resource_definitions t ON t.center=y.center AND t.id=$5 WHERE y.center=$1 AND y.id=$2`, c, v.YearID, v.ClassID, v.CourseID, v.SpaceKindID).Scan(&valid)
	if e != nil {
		return v, e
	}
	if !valid {
		v.Blockers = append(v.Blockers, "یکی از مراجع آموزشی یا نوع فضای ارائه غیرفعال یا ناسازگار شده است.")
	}
	for _, i := range v.Instructors {
		e = tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT FROM education_instructor_courses WHERE center=$1 AND instructor_id=$2 AND course_id=$3)", c, i.ID, v.CourseID).Scan(&valid)
		if e != nil {
			return v, e
		}
		if !i.Active || !valid {
			v.Blockers = append(v.Blockers, "مشخصات یا درس مجاز یکی از دبیران تغییر کرده است.")
		}
	}
	for _, item := range v.Equipment {
		e = tx.QueryRowContext(ctx, "SELECT active FROM education_resource_definitions WHERE deleted_at IS NULL AND center=$1 AND id=$2", c, item.ID).Scan(&valid)
		if e != nil {
			return v, e
		}
		if !valid {
			v.Blockers = append(v.Blockers, "یکی از تجهیزات موردنیاز غیرفعال شده است.")
		}
	}
	return v, nil
}
func (p Postgres) Offering(ctx context.Context, h []byte, c, id string) (Offering, error) {
	return planningRead(ctx, p, h, c, func(tx *sql.Tx) (Offering, error) { return loadOffering(ctx, tx, c, id) })
}
func (p Postgres) Offerings(ctx context.Context, h []byte, c string, q Query) (Page[Offering], error) {
	return planningRead(ctx, p, h, c, func(tx *sql.Tx) (Page[Offering], error) {
		out := Page[Offering]{Items: []Offering{}, Page: q.Page, PageSize: 20}
		if _, e := loadYear(ctx, tx, c, q.YearID, ""); e != nil {
			return out, e
		}
		ids, total, e := planningIDs(ctx, tx, "education_offerings", `x.center=$1 AND ($2='' OR strpos(translate(x.title,'يك','یک'),$2)>0) AND ($3='' OR x.id::text=$3) AND x.year_id::text=$4`, []any{c, q.Search, q.ID, q.YearID}, q.Page)
		out.Total = total
		if e != nil {
			return out, e
		}
		for _, id := range ids {
			v, e := loadOffering(ctx, tx, c, id)
			if e != nil {
				return out, e
			}
			out.Items = append(out.Items, v)
		}
		return out, nil
	})
}
func validateOfferingReferences(ctx context.Context, tx *sql.Tx, c string, v Offering) error {
	if _, e := requirePlanningYear(ctx, tx, c, v.YearID, v.Active); e != nil {
		return e
	}
	var active bool
	var capacity int
	var track, year string
	e := tx.QueryRowContext(ctx, "SELECT active,capacity,track_id,year_id FROM education_classes WHERE deleted_at IS NULL AND center=$1 AND id::text=$2 FOR SHARE", c, v.ClassID).Scan(&active, &capacity, &track, &year)
	if e != nil {
		return mapError(e)
	}
	if year != v.YearID {
		return rule("کلاس باید متعلق به همین سال تحصیلی باشد.")
	}
	if v.Active && (!active || capacity < v.Capacity) {
		return rule("کلاس غیرفعال است یا ظرفیت ارائه از ظرفیت کلاس بیشتر است.")
	}
	var periodYear string
	e = tx.QueryRowContext(ctx, "SELECT year_id FROM education_periods WHERE deleted_at IS NULL AND center=$1 AND id::text=$2", c, v.PeriodID).Scan(&periodYear)
	if e != nil {
		return mapError(e)
	}
	if periodYear != v.YearID {
		return rule("دوره باید متعلق به همین سال تحصیلی باشد.")
	}
	var courseTrack string
	e = tx.QueryRowContext(ctx, "SELECT active,coalesce(track_id::text,'') FROM education_catalog WHERE deleted_at IS NULL AND center=$1 AND id::text=$2 AND kind='course' FOR SHARE", c, v.CourseID).Scan(&active, &courseTrack)
	if e != nil {
		return mapError(e)
	}
	if v.Active && (!active || courseTrack != track) {
		return rule("درس باید فعال و متعلق به رشتهٔ همین کلاس باشد.")
	}
	for _, i := range v.Instructors {
		var name string
		var account int64
		var instructorYear string
		e = tx.QueryRowContext(ctx, "SELECT year_id,account_id FROM education_instructors WHERE deleted_at IS NULL AND center=$1 AND id::text=$2 FOR SHARE", c, i.ID).Scan(&instructorYear, &account)
		if e != nil {
			return mapError(e)
		}
		if instructorYear != v.YearID {
			return rule("پروندهٔ دبیر باید متعلق به همین سال باشد.")
		}
		e = tx.QueryRowContext(ctx, "SELECT a.display_name,m.active AND m.role='teacher' FROM accounts a JOIN memberships m ON m.account_id=a.id WHERE m.center=$1 AND a.id=$2 FOR SHARE OF m", c, account).Scan(&name, &active)
		if e != nil {
			return mapError(e)
		}
		if v.Active && !active {
			return rule("یکی از دبیران دیگر عضویت فعال با نقش دبیر ندارد.")
		}
		e = tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT FROM education_instructor_courses WHERE center=$1 AND instructor_id=$2 AND course_id=$3)", c, i.ID, v.CourseID).Scan(&active)
		if e != nil {
			return e
		}
		if v.Active && !active {
			return rule("درس انتخاب‌شده در درس‌های قابل‌تدریس یکی از دبیران ثبت نشده است.")
		}
	}
	if e = validateNeed(ctx, tx, c, SpaceNeed{KindID: v.SpaceKindID, Capacity: v.Capacity, Equipment: v.Equipment}, v.Active); e != nil {
		return e
	}
	var unused int
	e = tx.QueryRowContext(ctx, "SELECT revision FROM education_spaces WHERE deleted_at IS NULL AND center=$1 AND id::text=$2 FOR SHARE", c, v.SpaceID).Scan(&unused)
	if e != nil {
		return mapError(e)
	}
	space, e := loadSpace(ctx, tx, c, v.SpaceID)
	if e != nil {
		return e
	}
	if v.Active {
		checked := checkSpaceRecord(space, SpaceNeed{KindID: v.SpaceKindID, Capacity: v.Capacity, Equipment: v.Equipment})
		if !checked.Suitable {
			return rule("فضای پیشنهادی با ظرفیت، نوع فضا یا تجهیزات موردنیاز مطابقت ندارد. بررسی فضاها را دوباره اجرا کنید.")
		}
	}
	return nil
}
func (p Postgres) SaveOffering(ctx context.Context, h []byte, c, id string, cmd Command[Offering]) (Offering, error) {
	return command(ctx, p, h, c, cmd.RequestID, struct {
		ID      string
		Command Command[Offering]
	}{id, cmd}, func(tx *sql.Tx, a access.Actor) (Offering, string, int, error) {
		v := cmd.Value
		revision, e := guardPlanningRevision(ctx, tx, "education_offerings", c, id, cmd.ExpectedRevision)
		if e != nil {
			return v, id, 0, planningWriteError(e)
		}
		if id != "" {
			old, e := loadOffering(ctx, tx, c, id)
			if e != nil {
				return v, id, 0, planningWriteError(e)
			}
			if old.YearID != v.YearID || old.ClassID != v.ClassID || old.CourseID != v.CourseID || old.PeriodID != v.PeriodID {
				return v, id, 0, rule("سال، دوره، کلاس و درسِ ارائهٔ موجود قابل تغییر نیستند. ارائهٔ جدید تعریف کنید.")
			}
		}
		if e = validateOfferingReferences(ctx, tx, c, v); e != nil {
			return v, id, 0, planningWriteError(e)
		}
		if id == "" {
			e = tx.QueryRowContext(ctx, `INSERT INTO education_offerings(center,year_id,period_id,class_id,course_id,title,capacity,theory_minutes,practical_minutes,session_minutes,space_kind_id,preferred_space_id,active) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id`, c, v.YearID, v.PeriodID, v.ClassID, v.CourseID, v.Title, v.Capacity, v.TheoryMinutes, v.PracticalMinutes, pq.Array(v.SessionMinutes), v.SpaceKindID, v.SpaceID, v.Active).Scan(&id)
		} else {
			_, e = tx.ExecContext(ctx, `UPDATE education_offerings SET title=$3,capacity=$4,theory_minutes=$5,practical_minutes=$6,session_minutes=$7,space_kind_id=$8,preferred_space_id=$9,active=$10,revision=$11 WHERE center=$1 AND id=$2`, c, id, v.Title, v.Capacity, v.TheoryMinutes, v.PracticalMinutes, pq.Array(v.SessionMinutes), v.SpaceKindID, v.SpaceID, v.Active, revision)
		}
		if e != nil {
			return v, id, 0, planningWriteError(e)
		}
		if e = writeStock(ctx, tx, c, id, "offering", v.Equipment, v.Active); e != nil {
			return v, id, 0, planningWriteError(e)
		}
		if _, e = tx.ExecContext(ctx, "DELETE FROM education_offering_instructors WHERE center=$1 AND offering_id=$2", c, id); e != nil {
			return v, id, 0, planningWriteError(e)
		}
		for _, i := range v.Instructors {
			if _, e = tx.ExecContext(ctx, "INSERT INTO education_offering_instructors VALUES($1,$2,$3,$4)", c, id, v.YearID, i.ID); e != nil {
				return v, id, 0, planningWriteError(e)
			}
		}
		v, e = loadOffering(ctx, tx, c, id)
		return v, id, revision, e
	})
}
func (p Postgres) PlanningOptions(ctx context.Context, h []byte, c string, q PlanningQuery) (Page[PlanningOption], error) {
	return planningRead(ctx, p, h, c, func(tx *sql.Tx) (Page[PlanningOption], error) {
		out := Page[PlanningOption]{Items: []PlanningOption{}, Page: q.Page, PageSize: 20}
		if _, e := loadYear(ctx, tx, c, q.YearID, ""); e != nil {
			return out, e
		}
		var rows *sql.Rows
		var e error
		if q.Kind == "period" {
			const filter = ` FROM education_periods WHERE deleted_at IS NULL AND center=$1 AND year_id::text=$2 AND ($3='' OR strpos(translate(title,'يك','یک'),$3)>0) AND ($4='' OR id::text=$4)`
			if e = tx.QueryRowContext(ctx, "SELECT count(*)"+filter, c, q.YearID, q.Search, q.ID).Scan(&out.Total); e != nil {
				return out, e
			}
			rows, e = tx.QueryContext(ctx, "SELECT id,title,starts_on::text||' تا '||ends_on::text,true"+filter+" ORDER BY starts_on,id LIMIT 20 OFFSET $5", c, q.YearID, q.Search, q.ID, (q.Page-1)*20)
		} else {
			const filter = ` FROM education_instructors i JOIN accounts a ON a.id=i.account_id JOIN memberships m ON m.center=i.center AND m.account_id=i.account_id JOIN education_instructor_courses ic ON ic.center=i.center AND ic.instructor_id=i.id WHERE i.deleted_at IS NULL AND i.center=$1 AND i.year_id::text=$2 AND ic.course_id::text=$3 AND m.deleted_at IS NULL AND m.active AND m.role='teacher' AND ($4='' OR strpos(translate(a.display_name||' '||a.username,'يك','یک'),$4)>0) AND ($5='' OR i.id::text=$5)`
			if e = tx.QueryRowContext(ctx, "SELECT count(*)"+filter, c, q.YearID, q.CourseID, q.Search, q.ID).Scan(&out.Total); e != nil {
				return out, e
			}
			rows, e = tx.QueryContext(ctx, "SELECT i.id,a.display_name,a.username,true"+filter+" ORDER BY a.display_name,a.id LIMIT 20 OFFSET $6", c, q.YearID, q.CourseID, q.Search, q.ID, (q.Page-1)*20)
		}
		if e != nil {
			return out, e
		}
		defer rows.Close()
		for rows.Next() {
			var v PlanningOption
			if e = rows.Scan(&v.ID, &v.Title, &v.Detail, &v.Active); e != nil {
				return out, e
			}
			out.Items = append(out.Items, v)
		}
		return out, rows.Err()
	})
}
