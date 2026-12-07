package classroom

import (
	"arezo/internal/access"
	"arezo/internal/calendar"
	"context"
	"database/sql"
	"github.com/lib/pq"
	"time"
)

const sourceLocks = `LOCK TABLE accounts,centers,education_catalog,education_classes,education_instructors,education_offering_instructors,education_offerings,education_periods,education_years,memberships,roles,student_class_memberships,student_enrollments,student_unit_selections IN SHARE MODE`

func local(value, zone string) (time.Time, error) {
	t, e := time.Parse("2006-01-02T15:04", value)
	if e != nil {
		return t, Invalid
	}
	return calendar.LocalInstant(t.Format("2006-01-02"), t.Hour()*60+t.Minute(), zone)
}
func validateActivity(ctx context.Context, tx *sql.Tx, c string, course Course, v ActivityInput) (time.Time, time.Time, string, error) {
	module := ""
	if len(course.Modules) > 0 {
		if v.ModuleIndex < 1 || v.ModuleIndex > len(course.Modules) {
			return time.Time{}, time.Time{}, "", RuleError{"برای درس پودمانی یکی از پودمان‌های همین درس را انتخاب کنید."}
		}
		module = course.Modules[v.ModuleIndex-1]
	} else if v.ModuleIndex != 0 {
		return time.Time{}, time.Time{}, "", Invalid
	}
	opens, e := local(v.OpensAt, course.Timezone)
	due, ee := local(v.DueAt, course.Timezone)
	if e != nil || ee != nil || !opens.Before(due) {
		return opens, due, module, RuleError{"زمان آغاز و موعد در منطقهٔ زمانی مرکز باید معتبر و به ترتیب باشند."}
	}
	if v.OpensAt[:10] < course.StartsOn || v.DueAt[:10] > course.EndsOn {
		return opens, due, module, RuleError{"بازهٔ فعالیت باید داخل دورهٔ درس باشد."}
	}
	if v.SessionID != "" {
		var valid bool
		e = tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT FROM calendar_published_sessions WHERE center=$1 AND id::text=$2 AND offering_id::text=$3)", c, v.SessionID, course.ID).Scan(&valid)
		if e != nil {
			return opens, due, module, e
		}
		if !valid {
			return opens, due, module, RuleError{"جلسه باید متعلق به همین ارائهٔ درس باشد."}
		}
	}
	return opens, due, module, nil
}
func (s Postgres) Save(ctx context.Context, h []byte, c, off, id string, cmd Command) (out Result, result error) {
	defer func() { result = mutationError(result) }()
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	key := id
	if key == "" {
		key = off
	}
	if e = lock(ctx, tx, c, key); e != nil {
		return out, e
	}
	if cmd.Action == "publish" {
		if _, e = tx.ExecContext(ctx, sourceLocks); e != nil {
			return out, e
		}
	}
	a, e := authorize(ctx, tx, h, c)
	if e != nil {
		return out, e
	}
	course, e := loadCourse(ctx, tx, c, off, a)
	if e != nil {
		return out, e
	}
	if !course.Staff {
		return out, access.Denied
	}
	prior, hash, e := commandPrior(ctx, tx, c, a, off+"/"+id, cmd)
	if e != nil {
		return out, e
	}
	if prior != nil {
		return *prior, nil
	}
	var old Activity
	if id != "" {
		var oldCourse Course
		old, oldCourse, e = loadActivity(ctx, tx, c, id, a)
		if e != nil {
			return out, e
		}
		if oldCourse.ID != off {
			return out, Missing
		}
		if old.Revision != cmd.ExpectedRevision {
			return out, Conflict
		}
	} else if cmd.ExpectedRevision != 0 || cmd.Action != "save" {
		return out, Invalid
	}
	if id != "" && cmd.Action == "save" && old.Kind != cmd.Value.Kind && !a.all {
		if old.Kind == "assignment" && !a.assign || old.Kind == "assessment" && !a.grade {
			return out, access.Denied
		}
	}
	kind := cmd.Value.Kind
	if cmd.Action != "save" {
		kind = old.Kind
	}
	if !(a.all || kind == "assignment" && a.assign || kind == "assessment" && a.grade) {
		return out, access.Denied
	}
	if (cmd.Action == "save" || cmd.Action == "publish") && !course.Active {
		return out, RuleError{"مرجع آموزشی غیرفعال است؛ ابتدا وضعیت درس، سال و دوره را بررسی کنید."}
	}
	out = Result{ID: id, Revision: cmd.ExpectedRevision + 1}
	switch cmd.Action {
	case "save":
		if id != "" && old.State != "draft" {
			return out, RuleError{"محتوای فعالیت منتشرشده ثابت است؛ برای فعالیت تازه، پیش‌نویس جدید بسازید."}
		}
		opens, due, module, e := validateActivity(ctx, tx, c, course, cmd.Value)
		if e != nil {
			return out, e
		}
		v := cmd.Value
		if id == "" {
			e = tx.QueryRowContext(ctx, `INSERT INTO learning_activities(center,offering_id,session_id,title,body,kind,module_index,module_title,opens_at,due_at,audience_on,timezone,max_score,weight,allow_late,actor_id) VALUES($1,$2,NULLIF($3,'')::uuid,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING id`, c, off, v.SessionID, v.Title, v.Body, v.Kind, v.ModuleIndex, module, opens, due, v.OpensAt[:10], course.Timezone, v.MaxScore, v.Weight, v.AllowLate, a.ID).Scan(&out.ID)
		} else {
			_, e = tx.ExecContext(ctx, `UPDATE learning_activities SET session_id=NULLIF($3,'')::uuid,title=$4,body=$5,kind=$6,module_index=$7,module_title=$8,opens_at=$9,due_at=$10,audience_on=$11,timezone=$12,max_score=$13,weight=$14,allow_late=$15,revision=$16 WHERE center=$1 AND id::text=$2`, c, id, v.SessionID, v.Title, v.Body, v.Kind, v.ModuleIndex, module, opens, due, v.OpensAt[:10], course.Timezone, v.MaxScore, v.Weight, v.AllowLate, out.Revision)
		}
		if e != nil {
			return out, e
		}
		if _, e = tx.ExecContext(ctx, "DELETE FROM learning_activity_files WHERE center=$1 AND activity_id::text=$2 AND NOT(file_id::text=ANY(COALESCE($3::text[],'{}'::text[])))", c, out.ID, pq.Array(v.FileIDs)); e != nil {
			return out, e
		}
		for _, file := range v.FileIDs {
			var allowed bool
			e = tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT FROM learning_files f WHERE f.center=$1 AND f.id::text=$2 AND f.activity_id::text=$3 AND (f.owner_id=$4 OR EXISTS(SELECT FROM learning_activity_files af WHERE af.center=f.center AND af.file_id=f.id AND af.activity_id=f.activity_id)))`, c, file, out.ID, a.ID).Scan(&allowed)
			if e != nil {
				return out, e
			}
			if !allowed {
				return out, RuleError{"فایل باید در همین فعالیت بارگذاری شده باشد."}
			}
			if _, e = tx.ExecContext(ctx, "INSERT INTO learning_activity_files VALUES($1,$2,$3) ON CONFLICT DO NOTHING", c, out.ID, file); e != nil {
				return out, e
			}
		}
	case "publish":
		if old.State != "draft" {
			return out, RuleError{"فقط پیش‌نویس قابل انتشار است."}
		}
		_, due, module, e := validateActivity(ctx, tx, c, course, old.ActivityInput)
		if e != nil {
			return out, e
		}
		if module != old.ModuleTitle || course.Timezone != old.Timezone {
			return out, RuleError{"ساختار درس یا منطقهٔ زمانی تغییر کرده است؛ پیش‌نویس را بازبینی و ذخیره کنید."}
		}
		if !due.After(time.Now()) {
			return out, RuleError{"موعد فعالیت گذشته است؛ پیش‌نویس را اصلاح کنید."}
		}
		rows, e := tx.QueryContext(ctx, eligibleSQL, c, off, old.OpensAt[:10])
		if e != nil {
			return out, e
		}
		type person struct {
			id   int64
			name string
		}
		people := []person{}
		for rows.Next() {
			var p person
			if e = rows.Scan(&p.id, &p.name); e != nil {
				rows.Close()
				return out, e
			}
			people = append(people, p)
		}
		e = rows.Err()
		rows.Close()
		if e != nil {
			return out, e
		}
		if len(people) == 0 {
			return out, RuleError{"در تاریخ آغاز فعالیت، هنرجوی دارای انتخاب واحد معتبر وجود ندارد."}
		}
		for _, p := range people {
			if _, e = tx.ExecContext(ctx, "INSERT INTO learning_audience VALUES($1,$2,$3,$4)", c, id, p.id, p.name); e != nil {
				return out, e
			}
		}
		if _, e = tx.ExecContext(ctx, "UPDATE learning_activities SET state='published',revision=$3 WHERE center=$1 AND id::text=$2", c, id, out.Revision); e != nil {
			return out, e
		}
	case "extend":
		if old.State != "published" {
			return out, RuleError{"تمدید فقط برای فعالیت منتشرشده مجاز است."}
		}
		next := old.ActivityInput
		next.DueAt = cmd.Value.DueAt
		next.AllowLate = cmd.Value.AllowLate
		_, due, _, e := validateActivity(ctx, tx, c, course, next)
		if e != nil {
			return out, e
		}
		oldDue, e := local(old.DueAt, old.Timezone)
		if e != nil {
			return out, e
		}
		if !due.After(oldDue) || !due.After(time.Now()) || old.Timezone != course.Timezone {
			return out, RuleError{"موعد تازه باید از موعد قبلی و زمان فعلی جلوتر باشد و منطقهٔ زمانی تغییر نکرده باشد."}
		}
		if _, e = tx.ExecContext(ctx, "UPDATE learning_activities SET due_at=$3,allow_late=$4,revision=$5 WHERE center=$1 AND id::text=$2", c, id, due, next.AllowLate, out.Revision); e != nil {
			return out, e
		}
	case "restore":
		if old.State != "deleted" {
			return out, RuleError{"فقط پیش‌نویس بایگانی‌شده قابل بازیابی است."}
		}
		if _, e = tx.ExecContext(ctx, "UPDATE learning_activities SET state='draft',revision=$3 WHERE center=$1 AND id::text=$2", c, id, out.Revision); e != nil {
			return out, e
		}
	case "cancel", "delete":
		target := "cancelled"
		if cmd.Action == "delete" {
			target = "deleted"
			if old.State != "draft" {
				return out, RuleError{"فعالیت منتشرشده حذف نمی‌شود؛ از لغو با دلیل استفاده کنید."}
			}
		} else if old.State != "published" {
			return out, RuleError{"فقط فعالیت منتشرشده قابل لغو است."}
		}
		if _, e = tx.ExecContext(ctx, "UPDATE learning_activities SET state=$3,revision=$4 WHERE center=$1 AND id::text=$2", c, id, target, out.Revision); e != nil {
			return out, e
		}
	}
	if e = audit(ctx, tx, c, out.ID, a, cmd.Action, cmd.Reason, struct {
		Before Activity
		After  Command
	}{old, cmd}); e != nil {
		return out, e
	}
	return out, finish(ctx, tx, c, a, cmd.RequestID, hash, out)
}
