package sessions

import (
	"arezo/internal/calendar"
	"arezo/internal/education"
	"arezo/internal/scheduling"
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"github.com/lib/pq"
	"strings"
	"time"
)

// Eligible enrollments are evaluated at the session's local date, never today.
const studentsSQL = `SELECT DISTINCT e.account_id FROM student_unit_selections u JOIN student_enrollments e ON e.center=u.center AND e.id=u.enrollment_id JOIN student_class_memberships cm ON cm.center=u.center AND cm.id=u.membership_id JOIN memberships m ON m.center=e.center AND m.account_id=e.account_id JOIN roles r ON r.code=m.role WHERE u.center=$1 AND u.offering_id::text=$2 AND $3::date BETWEEN u.starts_on AND u.ends_on AND $3::date BETWEEN cm.starts_on AND cm.ends_on AND $3::date BETWEEN e.starts_on AND e.ends_on AND u.deleted_at IS NULL AND e.deleted_at IS NULL AND cm.deleted_at IS NULL AND m.active AND m.deleted_at IS NULL AND m.role='student' AND r.deleted_at IS NULL`

func inspect(ctx context.Context, tx *sql.Tx, c, id string, v Input) (Report, error) {
	return inspectMode(ctx, tx, c, id, v, nil, nil)
}

// WeeklyWindow previews one recurring lesson. The enclosing weekly plan owns
// inter-entry overlaps and aggregate loads; dated exceptions remain unpublished.
type WeeklyWindow struct{ Weekday, TeachingMinutes int }

func InspectWeekly(ctx context.Context, tx *sql.Tx, c string, v Input, window WeeklyWindow) (Report, error) {
	return inspectMode(ctx, tx, c, "", v, &window, nil)
}

type DraftLoad struct{ DailyMinutes, WeeklyMinutes int }

// DatedWindow adds other generated occurrences to the existing draft loads.
// Teaching time excludes explicit breaks; resource occupancy spans the window.
type DatedWindow struct {
	TeachingMinutes, OtherOfferingMinutes int
	ExcludePublishedSessionID             string
	FrozenStudents                        *[]int64
	Instructors                           map[string]DraftLoad
}

func InspectDated(ctx context.Context, tx *sql.Tx, c string, v Input, window DatedWindow) (Report, error) {
	return inspectMode(ctx, tx, c, "", v, nil, &window)
}
func inspectMode(ctx context.Context, tx *sql.Tx, c, id string, v Input, weeklyWindow *WeeklyWindow, datedWindow *DatedWindow) (Report, error) {
	excludePublished := ""
	if datedWindow != nil {
		excludePublished = datedWindow.ExcludePublishedSessionID
	}
	out := Report{Blockers: []Issue{}, Warnings: []Issue{}, Minutes: v.EndMinute - v.StartMinute, CheckedAt: time.Now().UTC().Format(time.RFC3339)}
	if weeklyWindow != nil {
		out.Minutes = weeklyWindow.TeachingMinutes
	}
	if datedWindow != nil {
		out.Minutes = datedWindow.TeachingMinutes
	}
	block := func(code, message string) { out.Blockers = append(out.Blockers, Issue{code, message}) }
	warn := func(code, message string) { out.Warnings = append(out.Warnings, Issue{code, message}) }
	var yearStart, yearEnd, periodStart, periodEnd, class, course, spaceKind string
	var capacity, approvedTheory, approvedPractical int
	var lengths pq.Int64Array
	var active bool
	e := tx.QueryRowContext(ctx, `SELECT c.timezone,y.starts_on::text,y.ends_on::text,p.starts_on::text,p.ends_on::text,o.class_id,o.course_id,o.space_kind_id,o.capacity,o.theory_minutes,o.practical_minutes,o.session_minutes,o.active AND o.deleted_at IS NULL AND y.active AND y.deleted_at IS NULL AND p.deleted_at IS NULL AND k.active AND k.deleted_at IS NULL AND course.active AND course.deleted_at IS NULL FROM education_offerings o JOIN centers c ON c.slug=o.center JOIN education_years y ON y.center=o.center AND y.id=o.year_id JOIN education_periods p ON p.center=o.center AND p.id=o.period_id JOIN education_classes k ON k.center=o.center AND k.id=o.class_id JOIN education_catalog course ON course.center=o.center AND course.id=o.course_id WHERE o.center=$1 AND o.id::text=$2 AND o.year_id::text=$3`, c, v.OfferingID, v.YearID).Scan(&out.Timezone, &yearStart, &yearEnd, &periodStart, &periodEnd, &class, &course, &spaceKind, &capacity, &approvedTheory, &approvedPractical, &lengths, &active)
	if e == sql.ErrNoRows {
		return out, Invalid
	}
	if e != nil {
		return out, e
	}
	if !active {
		block("offering.inactive", "سال، دوره، کلاس یا درس این ارائه غیرفعال یا حذف شده است.")
	}
	if weeklyWindow == nil && (v.Date < yearStart || v.Date > yearEnd || v.Date < periodStart || v.Date > periodEnd) {
		block("date.outside", "تاریخ جلسه باید داخل بازهٔ سال و دورهٔ ارائه باشد.")
	}
	validLength := false
	for _, length := range lengths {
		if int64(out.Minutes) == length {
			validLength = true
		}
	}
	if !validLength {
		block("duration.invalid", "مدت جلسه با طول‌های مجاز این ارائه مطابقت ندارد.")
	}
	approved := approvedTheory
	if v.LessonKind == "practical" {
		approved = approvedPractical
	}
	if approved == 0 {
		block("lesson.kind", "برای این نوع جلسه در ارائه ساعت مصوب تعریف نشده است.")
	}
	var otherMinutes int
	if weeklyWindow == nil {
		e = tx.QueryRowContext(ctx, `SELECT coalesce(sum(end_minute-start_minute),0) FROM calendar_session_drafts WHERE center=$1 AND offering_id::text=$2 AND id::text<>$3 AND lesson_kind=$4 AND deleted_at IS NULL AND active`, c, v.OfferingID, id, v.LessonKind).Scan(&otherMinutes)
		if e != nil {
			return out, e
		}
	}
	if weeklyWindow == nil {
		var published int
		if e = tx.QueryRowContext(ctx, `SELECT coalesce(sum(teaching_minutes),0) FROM calendar_published_sessions WHERE center=$1 AND offering_id::text=$2 AND lesson_kind=$3 AND state='scheduled' AND id::text<>$4 AND NOT EXISTS(SELECT FROM attendance_registers ar WHERE ar.center=calendar_published_sessions.center AND ar.session_id=calendar_published_sessions.id AND ar.state='finalized' AND ar.outcome='not_held')`, c, v.OfferingID, v.LessonKind, excludePublished).Scan(&published); e != nil {
			return out, e
		}
		otherMinutes += published
	}
	if datedWindow != nil {
		otherMinutes += datedWindow.OtherOfferingMinutes
	}
	if approved > 0 && otherMinutes+out.Minutes > approved {
		block("hours.exceeded", fmt.Sprintf("مجموع پیش‌نویس‌های فعال از %d دقیقهٔ مصوب این نوع درس بیشتر می‌شود.", approved))
	}
	if weeklyWindow == nil {
		if e = tx.QueryRowContext(ctx, "SELECT count(*) FROM ("+studentsSQL+") candidates", c, v.OfferingID, v.Date).Scan(&out.Participants); e != nil {
			return out, e
		}
		if datedWindow != nil && datedWindow.FrozenStudents != nil {
			var eligible pq.Int64Array
			if e = tx.QueryRowContext(ctx, "SELECT coalesce(array_agg(account_id),'{}'::bigint[]) FROM ("+studentsSQL+") candidates", c, v.OfferingID, v.Date).Scan(&eligible); e != nil {
				return out, e
			}
			found := map[int64]bool{}
			for _, account := range eligible {
				found[account] = true
			}
			for _, account := range *datedWindow.FrozenStudents {
				if !found[account] {
					block("student.ineligible", "حداقل یک هنرجوی فهرست قطعی در تاریخ جدید انتخاب واحد معتبر ندارد.")
					break
				}
			}
			out.Participants = len(*datedWindow.FrozenStudents)
		}
		if out.Participants == 0 {
			warn("students.empty", "در تاریخ جلسه هنوز انتخاب واحد فعالی برای این ارائه وجود ندارد.")
		}
		if out.Participants > capacity {
			block("offering.capacity", "تعداد هنرجویان تاریخ جلسه از ظرفیت ارائه بیشتر است.")
		}
	}
	space := scheduling.Space{ID: v.SpaceID}
	e = tx.QueryRowContext(ctx, `SELECT s.kind_id,s.capacity,s.active AND s.deleted_at IS NULL AND d.active AND d.deleted_at IS NULL FROM education_spaces s JOIN education_resource_definitions d ON d.center=s.center AND d.id=s.kind_id WHERE s.center=$1 AND s.id::text=$2`, c, v.SpaceID).Scan(&space.KindID, &space.Capacity, &space.Active)
	if e == sql.ErrNoRows {
		return out, Invalid
	}
	if e != nil {
		return out, e
	}
	need := scheduling.Requirements{Participants: capacity, KindID: spaceKind}
	rows, e := tx.QueryContext(ctx, `SELECT e.equipment_id,e.quantity,d.title,d.active AND d.deleted_at IS NULL FROM education_offering_equipment e JOIN education_resource_definitions d ON d.center=e.center AND d.id=e.equipment_id WHERE e.center=$1 AND e.offering_id::text=$2`, c, v.OfferingID)
	if e != nil {
		return out, e
	}
	names := map[string]string{}
	for rows.Next() {
		var item scheduling.Equipment
		var title string
		var enabled bool
		if e = rows.Scan(&item.ID, &item.Count, &title, &enabled); e != nil {
			rows.Close()
			return out, e
		}
		names[item.ID] = title
		need.Equipment = append(need.Equipment, item)
		if !enabled {
			block("equipment.inactive", "تجهیز «"+title+"» غیرفعال یا حذف شده است.")
		}
	}
	e = rows.Err()
	rows.Close()
	if e != nil {
		return out, e
	}
	rows, e = tx.QueryContext(ctx, `SELECT x.equipment_id,x.quantity FROM education_space_equipment x JOIN education_resource_definitions d ON d.center=x.center AND d.id=x.equipment_id WHERE x.center=$1 AND x.space_id::text=$2 AND d.active AND d.deleted_at IS NULL`, c, v.SpaceID)
	if e != nil {
		return out, e
	}
	for rows.Next() {
		var item scheduling.Equipment
		if e = rows.Scan(&item.ID, &item.Count); e != nil {
			rows.Close()
			return out, e
		}
		space.Equipment = append(space.Equipment, item)
	}
	e = rows.Err()
	rows.Close()
	if e != nil {
		return out, e
	}
	for _, issue := range scheduling.CheckSpace(space, need) {
		switch issue.Code {
		case "space.inactive":
			block(issue.Code, "فضای انتخاب‌شده غیرفعال یا حذف شده است.")
		case "space.kind":
			block(issue.Code, "نوع فضای انتخاب‌شده با ارائه سازگار نیست.")
		case "capacity.insufficient":
			block(issue.Code, fmt.Sprintf("فضا برای ظرفیت مصوب %d نفر مناسب نیست؛ ظرفیت فضا %d نفر است.", capacity, space.Capacity))
		case "equipment.insufficient":
			block(issue.Code, fmt.Sprintf("کمبود «%s»: نیاز %d، موجود %d.", names[issue.ResourceID], issue.Required, issue.Available))
		default:
			block(issue.Code, "اطلاعات منابع معتبر نیست.")
		}
	}
	localDate, _ := time.Parse("2006-01-02", v.Date)
	weekStart := localDate.AddDate(0, 0, -((int(localDate.Weekday()) + 1) % 7)).Format("2006-01-02")
	weekEnd := localDate.AddDate(0, 0, 6-((int(localDate.Weekday())+1)%7)).Format("2006-01-02")
	for _, instructor := range v.InstructorIDs {
		var account int64
		var name string
		var enabled, qualified, assigned bool
		var daily, weekly int
		var ranges, exceptions []byte
		e = tx.QueryRowContext(ctx, `SELECT i.account_id,a.display_name,i.deleted_at IS NULL AND m.active AND m.deleted_at IS NULL AND m.role='teacher' AND r.deleted_at IS NULL,i.daily_minutes,i.weekly_minutes,i.availability,i.exceptions,EXISTS(SELECT FROM education_instructor_courses x JOIN education_catalog course ON course.center=x.center AND course.id=x.course_id WHERE x.center=i.center AND x.instructor_id=i.id AND x.course_id::text=$4 AND course.active AND course.deleted_at IS NULL),EXISTS(SELECT FROM education_offering_instructors x WHERE x.center=i.center AND x.offering_id::text=$5 AND x.instructor_id=i.id) FROM education_instructors i JOIN accounts a ON a.id=i.account_id JOIN memberships m ON m.center=i.center AND m.account_id=i.account_id JOIN roles r ON r.code=m.role WHERE i.center=$1 AND i.id::text=$2 AND i.year_id::text=$3`, c, instructor, v.YearID, course, v.OfferingID).Scan(&account, &name, &enabled, &daily, &weekly, &ranges, &exceptions, &qualified, &assigned)
		if e == sql.ErrNoRows {
			return out, Invalid
		}
		if e != nil {
			return out, e
		}
		if !enabled {
			block("instructor.inactive", "حساب یا پروندهٔ «"+name+"» غیرفعال یا حذف شده است.")
		}
		if !qualified || !assigned {
			block("instructor.unqualified", "«"+name+"» باید هم واجد تدریس درس و هم دبیر مجاز همین ارائه باشد.")
		}
		var availability []education.WeeklyRange
		var overrides []education.AvailabilityException
		if e = json.Unmarshal(ranges, &availability); e != nil {
			return out, e
		}
		if e = json.Unmarshal(exceptions, &overrides); e != nil {
			return out, e
		}
		available := []scheduling.Interval{}
		rangesForDay := education.AvailabilityOn(localDate, availability, overrides)
		if weeklyWindow != nil {
			rangesForDay = nil
			for _, r := range availability {
				if r.Day == (weeklyWindow.Weekday+1)%7 {
					rangesForDay = append(rangesForDay, education.TimeRange{Start: r.Start, End: r.End})
				}
			}
		}
		for _, r := range rangesForDay {
			available = append(available, scheduling.Interval{Start: r.Start, End: r.End})
		}
		covered := scheduling.Covers(available, scheduling.Interval{Start: v.StartMinute, End: v.EndMinute})
		if !covered {
			if weeklyWindow == nil {
				block("instructor.unavailable", "جلسه خارج از زمان آزاد «"+name+"» است؛ استثنای همان روز نیز بررسی شده است.")
			} else {
				block("instructor.unavailable", "بازهٔ جلسه خارج از زمان آزاد هفتگی «"+name+"» است.")
			}
		}
		var dayMinutes, weekMinutes int
		if weeklyWindow == nil {
			e = tx.QueryRowContext(ctx, `SELECT coalesce(sum(d.end_minute-d.start_minute) FILTER(WHERE d.session_date=$3::date),0),coalesce(sum(d.end_minute-d.start_minute),0) FROM calendar_session_drafts d JOIN calendar_session_draft_instructors di ON di.center=d.center AND di.draft_id=d.id JOIN education_instructors i ON i.center=di.center AND i.id=di.instructor_id WHERE d.center=$1 AND i.account_id=$2 AND d.deleted_at IS NULL AND d.active AND d.id::text<>$4 AND d.session_date BETWEEN $5::date AND $6::date`, c, account, v.Date, id, weekStart, weekEnd).Scan(&dayMinutes, &weekMinutes)
			if e != nil {
				return out, e
			}
		}
		if weeklyWindow == nil {
			var pd, pw int
			if e = tx.QueryRowContext(ctx, `SELECT coalesce(sum(d.teaching_minutes) FILTER(WHERE d.session_date=$3::date),0),coalesce(sum(d.teaching_minutes),0) FROM calendar_published_sessions d JOIN calendar_published_instructors i ON i.center=d.center AND i.session_id=d.id WHERE d.center=$1 AND i.account_id=$2 AND d.state='scheduled' AND d.id::text<>$6 AND NOT EXISTS(SELECT FROM attendance_registers ar WHERE ar.center=d.center AND ar.session_id=d.id AND ar.state='finalized' AND ar.outcome='not_held') AND d.session_date BETWEEN $4::date AND $5::date`, c, account, v.Date, weekStart, weekEnd, excludePublished).Scan(&pd, &pw); e != nil {
				return out, e
			}
			dayMinutes += pd
			weekMinutes += pw
		}
		if datedWindow != nil {
			extra := datedWindow.Instructors[instructor]
			dayMinutes += extra.DailyMinutes
			weekMinutes += extra.WeeklyMinutes
		}
		if dayMinutes+out.Minutes > daily {
			block("instructor.daily", fmt.Sprintf("سقف روزانهٔ «%s» %d دقیقه است؛ مجموع این پیش‌نویس‌ها %d دقیقه می‌شود.", name, daily, dayMinutes+out.Minutes))
		}
		if weekMinutes+out.Minutes > weekly {
			block("instructor.weekly", fmt.Sprintf("سقف هفتگی «%s» %d دقیقه است؛ مجموع این پیش‌نویس‌ها %d دقیقه می‌شود.", name, weekly, weekMinutes+out.Minutes))
		}
	}
	if weeklyWindow == nil {
		// Shared calendar predicates are evaluated in this transaction. Drafts never
		// promise reservation; publication will recheck under a reservation lock.
		blackouts, e := calendar.FindBlackouts(ctx, tx, c, calendar.Window{YearID: v.YearID, Date: v.Date, StartMinute: v.StartMinute, EndMinute: v.EndMinute, SpaceID: v.SpaceID, InstructorIDs: v.InstructorIDs})
		if e != nil {
			return out, e
		}
		for _, item := range blackouts {
			block("blackout", "محدودیت تقویم: «"+item.Title+"».")
		}
		rows, e = tx.QueryContext(ctx, `SELECT d.id,o.title,d.space_id::text=$6,o.class_id::text=$7,EXISTS(SELECT FROM calendar_session_draft_instructors di JOIN education_instructors oldi ON oldi.center=di.center AND oldi.id=di.instructor_id JOIN education_instructors newi ON newi.center=oldi.center AND newi.account_id=oldi.account_id WHERE di.center=d.center AND di.draft_id=d.id AND newi.id::text=ANY($8::text[])),d.offering_id::text FROM calendar_session_drafts d JOIN education_offerings o ON o.center=d.center AND o.id=d.offering_id WHERE d.center=$1 AND d.session_date=$2::date AND d.id::text<>$3 AND d.active AND d.deleted_at IS NULL AND d.start_minute<$5 AND d.end_minute>$4 ORDER BY d.id`, c, v.Date, id, v.StartMinute, v.EndMinute, v.SpaceID, class, pq.Array(v.InstructorIDs))
		if e != nil {
			return out, e
		}
		type overlap struct {
			id, title, offering   string
			space, class, teacher bool
		}
		others := []overlap{}
		for rows.Next() {
			var x overlap
			if e = rows.Scan(&x.id, &x.title, &x.space, &x.class, &x.teacher, &x.offering); e != nil {
				rows.Close()
				return out, e
			}
			others = append(others, x)
		}
		e = rows.Err()
		rows.Close()
		if e != nil {
			return out, e
		}
		for _, x := range others {
			if x.space {
				block("overlap.space", "فضا با پیش‌نویس «"+x.title+"» هم‌زمان است.")
			}
			if x.class {
				block("overlap.class", "کلاس با پیش‌نویس «"+x.title+"» هم‌زمان است.")
			}
			if x.teacher {
				block("overlap.instructor", "حداقل یک دبیر با پیش‌نویس «"+x.title+"» هم‌زمان است.")
			}
			var shared int
			currentStudents := studentsSQL
			if datedWindow != nil && datedWindow.FrozenStudents != nil {
				currentStudents = "SELECT unnest($5::bigint[]) AS account_id WHERE $1::text<>'' AND $2::text<>'' AND $3::date IS NOT NULL"
			}
			query := "SELECT count(*) FROM (" + currentStudents + ") current_students JOIN (" + strings.ReplaceAll(studentsSQL, "u.offering_id::text=$2", "u.offering_id::text=$4") + ") other_students USING(account_id)"
			args := []any{c, v.OfferingID, v.Date, x.offering}
			if datedWindow != nil && datedWindow.FrozenStudents != nil {
				args = append(args, pq.Array(*datedWindow.FrozenStudents))
			}
			if e = tx.QueryRowContext(ctx, query, args...).Scan(&shared); e != nil {
				return out, e
			}
			if shared > 0 {
				block("overlap.student", fmt.Sprintf("%d هنرجوی مشترک با پیش‌نویس «%s» هم‌زمان هستند.", shared, x.title))
			}
		}
	}
	if weeklyWindow == nil {
		start, se := calendar.LocalInstant(v.Date, v.StartMinute, out.Timezone)
		end, ee := calendar.LocalInstant(v.Date, v.EndMinute, out.Timezone)
		if se != nil || ee != nil {
			block("time.ambiguous", "زمان جلسه در منطقهٔ زمانی مرکز وجود ندارد یا مبهم است.")
		} else {
			eligibleStudents := studentsSQL
			var frozen []int64
			if datedWindow != nil && datedWindow.FrozenStudents != nil {
				eligibleStudents = "SELECT unnest($10::bigint[]) AS account_id WHERE $1::text<>'' AND $2::text<>'' AND $3::date IS NOT NULL"
				frozen = *datedWindow.FrozenStudents
			}
			reservationSQL := `SELECT DISTINCT r.kind FROM calendar_reservations r WHERE r.center=$1 AND r.session_id::text<>$9 AND r.released_at IS NULL AND r.starts_at<$5 AND r.ends_at>$4 AND ((r.kind='space' AND r.resource_key=$6) OR (r.kind='class' AND r.resource_key=$7) OR (r.kind='instructor' AND r.resource_key IN(SELECT account_id::text FROM education_instructors WHERE center=$1 AND id::text=ANY($8::text[]))) OR (r.kind='student' AND r.resource_key IN(SELECT account_id::text FROM (` + eligibleStudents + `) eligible)))`
			args := []any{c, v.OfferingID, v.Date, start, end, v.SpaceID, class, pq.Array(v.InstructorIDs), excludePublished}
			if datedWindow != nil && datedWindow.FrozenStudents != nil {
				args = append(args, pq.Array(frozen))
			}
			rows, e := tx.QueryContext(ctx, reservationSQL, args...)
			if e != nil {
				return out, e
			}
			for rows.Next() {
				var kind string
				if e = rows.Scan(&kind); e != nil {
					rows.Close()
					return out, e
				}
				labels := map[string]string{"space": "فضا", "class": "کلاس", "instructor": "دبیر", "student": "هنرجو"}
				block("published."+kind, "رزرو قطعیِ هم‌زمان برای «"+labels[kind]+"» وجود دارد.")
			}
			e = rows.Err()
			rows.Close()
			if e != nil {
				return out, e
			}
		}
	}
	if !v.Enabled {
		warn("draft.excluded", "این پیش‌نویس از محاسبهٔ تداخل و ساعتِ سایر پیش‌نویس‌ها کنار گذاشته شده است.")
	}
	if weeklyWindow == nil {
		warn("draft.unreserved", "این گزارش رزرو یا مجوز انتشار نیست؛ منابع و عضویت‌ها ممکن است تغییر کنند.")
	}
	out.Feasible = len(out.Blockers) == 0
	return out, nil
}
