package enrollment

import (
	"arezo/internal/access"
	"context"
	"database/sql"
)

// Occupancy counts the maximum simultaneous membership, not the sum of all
// students whose intervals happen to touch the requested interval.
func Occupancy(ctx context.Context, tx *sql.Tx, table, column, c, key, start, end, exclude string) (int, error) {
	if !((table == "student_class_memberships" && column == "class_id") || (table == "student_unit_selections" && column == "offering_id")) {
		return 0, Invalid
	}
	var n int
	q := `WITH events AS(SELECT greatest(starts_on,$3::date) d,1 delta FROM ` + table + ` WHERE center=$1 AND ` + column + `::text=$2 AND deleted_at IS NULL AND id::text<>$5 AND starts_on<=$4::date AND ends_on>=$3::date
 UNION ALL SELECT least(ends_on,$4::date)+1,-1 FROM ` + table + ` WHERE center=$1 AND ` + column + `::text=$2 AND deleted_at IS NULL AND id::text<>$5 AND starts_on<=$4::date AND ends_on>=$3::date),daily AS(SELECT d,sum(delta) delta FROM events GROUP BY d),running AS(SELECT sum(delta)OVER(ORDER BY d) n FROM daily) SELECT coalesce(max(n),0) FROM running`
	e := tx.QueryRowContext(ctx, q, c, key, start, end, exclude).Scan(&n)
	return n, e
}
func checkClass(ctx context.Context, tx *sql.Tx, c string, p Profile, class, start, end, exclude string) error {
	if start < p.StartsOn || end > p.EndsOn {
		return RuleError{"بازهٔ عضویت باید داخل بازهٔ ثبت‌نام سالانه باشد."}
	}
	var year, track, grade string
	var active bool
	var capacity int
	e := tx.QueryRowContext(ctx, "SELECT year_id,track_id,grade_id,active,capacity FROM education_classes WHERE center=$1 AND id::text=$2 AND deleted_at IS NULL FOR UPDATE", c, class).Scan(&year, &track, &grade, &active, &capacity)
	if e != nil {
		return mapError(e)
	}
	if !active || year != p.YearID || track != p.TrackID || grade != p.GradeID {
		return RuleError{"کلاس باید فعال و متعلق به سال، رشته و پایهٔ همین ثبت‌نام باشد."}
	}
	n, e := Occupancy(ctx, tx, "student_class_memberships", "class_id", c, class, start, end, exclude)
	if e != nil {
		return e
	}
	if n >= capacity {
		return RuleError{"ظرفیت کلاس در بخشی از بازهٔ انتخاب‌شده تکمیل است."}
	}
	return nil
}
func (s Postgres) Place(ctx context.Context, h []byte, c, id string, cmd Command[Placement]) (Profile, error) {
	return s.write(ctx, h, c, id, cmd.RequestID, "placement", cmd.ExpectedRevision, cmd, func(tx *sql.Tx, a access.Actor, p Profile) (string, error) {
		v := cmd.Value
		if e := checkClass(ctx, tx, c, p, v.ClassID, v.StartsOn, v.EndsOn, ""); e != nil {
			return id, e
		}
		_, e := tx.ExecContext(ctx, "INSERT INTO student_class_memberships(center,year_id,enrollment_id,class_id,starts_on,ends_on) VALUES($1,$2,$3,$4,$5,$6)", c, p.YearID, id, v.ClassID, v.StartsOn, v.EndsOn)
		return id, e
	})
}
func (s Postgres) Transfer(ctx context.Context, h []byte, c, id string, cmd Command[Transfer]) (Profile, error) {
	return s.write(ctx, h, c, id, cmd.RequestID, "transfer", cmd.ExpectedRevision, cmd, func(tx *sql.Tx, a access.Actor, p Profile) (string, error) {
		v := cmd.Value
		var old ClassMembership
		for _, m := range p.Classes {
			if m.ID == v.MembershipID {
				old = m
				break
			}
		}
		if old.ID == "" {
			return id, Missing
		}
		if v.EffectiveOn <= old.StartsOn || v.EffectiveOn > old.EndsOn || v.ClassID == old.ClassID {
			return id, RuleError{"تاریخ انتقال باید پس از آغاز و داخل بازهٔ عضویت قبلی باشد؛ کلاس مقصد باید متفاوت باشد."}
		}
		rows, e := tx.QueryContext(ctx, "SELECT id FROM education_classes WHERE center=$1 AND id::text IN($2,$3) ORDER BY id FOR UPDATE", c, old.ClassID, v.ClassID)
		if e != nil {
			return id, e
		}
		for rows.Next() {
		}
		e = rows.Err()
		rows.Close()
		if e != nil {
			return id, e
		}
		if e = checkClass(ctx, tx, c, p, v.ClassID, v.EffectiveOn, old.EndsOn, ""); e != nil {
			return id, e
		}
		// A future unit must be explicitly removed first; never silently discard it.
		var future bool
		e = tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT FROM student_unit_selections WHERE center=$1 AND membership_id=$2 AND deleted_at IS NULL AND starts_on>=$3::date)", c, old.ID, v.EffectiveOn).Scan(&future)
		if e != nil {
			return id, e
		}
		if future {
			return id, RuleError{"انتخاب واحدی وجود دارد که از تاریخ انتقال یا بعد از آن شروع می‌شود؛ ابتدا آن را تعیین تکلیف کنید."}
		}
		_, e = tx.ExecContext(ctx, "UPDATE student_unit_selections SET ends_on=$3::date-1,revision=revision+1 WHERE center=$1 AND membership_id=$2 AND deleted_at IS NULL AND ends_on>=$3::date", c, old.ID, v.EffectiveOn)
		if e != nil {
			return id, e
		}
		_, e = tx.ExecContext(ctx, "UPDATE student_class_memberships SET ends_on=$3::date-1,revision=revision+1 WHERE center=$1 AND id=$2", c, old.ID, v.EffectiveOn)
		if e != nil {
			return id, e
		}
		_, e = tx.ExecContext(ctx, "INSERT INTO student_class_memberships(center,year_id,enrollment_id,class_id,starts_on,ends_on) VALUES($1,$2,$3,$4,$5,$6)", c, p.YearID, id, v.ClassID, v.EffectiveOn, old.EndsOn)
		return id, e
	})
}
func checkUnit(ctx context.Context, tx *sql.Tx, c string, p Profile, v Selection, exclude string) error {
	var membership ClassMembership
	for _, m := range p.Classes {
		if m.ID == v.MembershipID {
			membership = m
			break
		}
	}
	if membership.ID == "" {
		return Missing
	}
	var year, class, course, start, end string
	var capacity int
	var active bool
	e := tx.QueryRowContext(ctx, "SELECT o.year_id,o.class_id,o.course_id,p.starts_on::text,p.ends_on::text,o.capacity,o.active AND p.deleted_at IS NULL AND k.active AND k.deleted_at IS NULL AND d.active AND d.deleted_at IS NULL FROM education_offerings o JOIN education_periods p ON p.center=o.center AND p.id=o.period_id JOIN education_classes k ON k.center=o.center AND k.id=o.class_id JOIN education_catalog d ON d.center=o.center AND d.id=o.course_id WHERE o.center=$1 AND o.id::text=$2 AND o.deleted_at IS NULL FOR UPDATE OF o", c, v.OfferingID).Scan(&year, &class, &course, &start, &end, &capacity, &active)
	if e != nil {
		return mapError(e)
	}
	if !active || year != p.YearID || class != membership.ClassID || v.StartsOn < membership.StartsOn || v.EndsOn > membership.EndsOn || v.StartsOn < start || v.EndsOn > end {
		return RuleError{"ارائه باید فعال و متعلق به همین کلاس باشد؛ بازهٔ انتخاب واحد باید داخل عضویت کلاس و دورهٔ ارائه قرار بگیرد."}
	}
	n, e := Occupancy(ctx, tx, "student_unit_selections", "offering_id", c, v.OfferingID, v.StartsOn, v.EndsOn, exclude)
	if e != nil {
		return e
	}
	if n >= capacity {
		return RuleError{"ظرفیت این ارائه در بخشی از بازهٔ انتخاب‌شده تکمیل است."}
	}
	var duplicate bool
	e = tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT FROM student_unit_selections u JOIN education_offerings o ON o.center=u.center AND o.id=u.offering_id WHERE u.center=$1 AND u.enrollment_id=$2 AND u.deleted_at IS NULL AND u.id::text<>$3 AND o.course_id=$4 AND u.starts_on<=$6::date AND u.ends_on>=$5::date)", c, p.ID, exclude, course, v.StartsOn, v.EndsOn).Scan(&duplicate)
	if e != nil {
		return e
	}
	if duplicate {
		return RuleError{"این درس در بازهٔ انتخاب‌شده قبلاً برای هنرجو ثبت شده است."}
	}
	return nil
}
func (s Postgres) Select(ctx context.Context, h []byte, c, id string, cmd Command[Selection]) (Profile, error) {
	return s.write(ctx, h, c, id, cmd.RequestID, "selection", cmd.ExpectedRevision, cmd, func(tx *sql.Tx, a access.Actor, p Profile) (string, error) {
		v := cmd.Value
		if e := checkUnit(ctx, tx, c, p, v, ""); e != nil {
			return id, e
		}
		_, e := tx.ExecContext(ctx, "INSERT INTO student_unit_selections(center,year_id,enrollment_id,membership_id,offering_id,starts_on,ends_on) VALUES($1,$2,$3,$4,$5,$6,$7)", c, p.YearID, id, v.MembershipID, v.OfferingID, v.StartsOn, v.EndsOn)
		return id, e
	})
}

// ValidateRestore is called by the shared recycle bin, inside its transaction.
// Restoration must obey the same capacity and interval rules as a new placement.
func ValidateRestore(ctx context.Context, tx *sql.Tx, c, resource, key string, lock bool) error {
	if resource == "enrollments" {
		return nil
	}
	table := "student_class_memberships"
	if resource == "unit-selections" {
		table = "student_unit_selections"
	}
	var enrollment string
	e := tx.QueryRowContext(ctx, "SELECT enrollment_id FROM "+table+" WHERE center=$1 AND id::text=$2", c, key).Scan(&enrollment)
	if e != nil {
		return mapError(e)
	}
	p, e := load(ctx, tx, c, enrollment, lock)
	if e != nil {
		return e
	}
	if resource == "class-memberships" {
		var v Placement
		e = tx.QueryRowContext(ctx, "SELECT class_id,starts_on::text,ends_on::text FROM student_class_memberships WHERE center=$1 AND id::text=$2", c, key).Scan(&v.ClassID, &v.StartsOn, &v.EndsOn)
		if e != nil {
			return e
		}
		if e = checkClass(ctx, tx, c, p, v.ClassID, v.StartsOn, v.EndsOn, key); e != nil {
			return e
		}
		for _, m := range p.Classes {
			if v.StartsOn <= m.EndsOn && v.EndsOn >= m.StartsOn {
				return RuleError{"بازهٔ عضویت با یک کلاس موجود تداخل دارد."}
			}
		}
		return nil
	}
	var v Selection
	e = tx.QueryRowContext(ctx, "SELECT membership_id,offering_id,starts_on::text,ends_on::text FROM student_unit_selections WHERE center=$1 AND id::text=$2", c, key).Scan(&v.MembershipID, &v.OfferingID, &v.StartsOn, &v.EndsOn)
	if e != nil {
		return e
	}
	return checkUnit(ctx, tx, c, p, v, key)
}
