package weekly

import (
	"arezo/internal/sessions"
	"context"
	"database/sql"
	"fmt"
	"github.com/lib/pq"
	"time"
)

func inspect(ctx context.Context, tx *sql.Tx, c string, v Record) (Detail, error) {
	out := Detail{Record: v, Report: Report{Blockers: []Issue{}, Warnings: []Issue{}, Progress: []Progress{}, CheckedAt: time.Now().UTC().Format(time.RFC3339)}, Classes: []Choice{}, Offerings: []Choice{}, Spaces: []Choice{}, Instructors: []Choice{}}
	block := func(entry, other, code, message string) {
		out.Report.Blockers = append(out.Report.Blockers, Issue{entry, other, code, message})
	}
	warn := func(entry, code, message string) {
		out.Report.Warnings = append(out.Report.Warnings, Issue{EntryID: entry, Code: code, Message: message})
	}
	var revision int
	var active bool
	var startsOn, endsOn string
	e := tx.QueryRowContext(ctx, `SELECT b.revision,b.active AND b.deleted_at IS NULL AND y.active AND y.deleted_at IS NULL AND p.deleted_at IS NULL,greatest(y.starts_on,p.starts_on)::text,least(y.ends_on,p.ends_on)::text FROM calendar_bell_patterns b JOIN education_years y ON y.center=b.center AND y.id=b.year_id JOIN education_periods p ON p.center=b.center AND p.id=b.period_id WHERE b.center=$1 AND b.id::text=$2`, c, v.PatternID).Scan(&revision, &active, &startsOn, &endsOn)
	if e == sql.ErrNoRows {
		return out, Invalid
	}
	if e != nil {
		return out, e
	}
	if !active {
		block("", "", "pattern.inactive", "ساعت‌بندی، سال یا دوره غیرفعال یا حذف شده است.")
	}
	if v.Pattern.StartsOn < startsOn || v.Pattern.EndsOn > endsOn {
		block("", "", "pattern.dates", "بازهٔ ساعت‌بندی ذخیره‌شده بیرون از سال یا دورهٔ فعلی است.")
	}
	if revision != v.Pattern.Revision {
		warn("", "pattern.changed", "ساعت‌بندی اصلی تغییر کرده است؛ جدول همچنان از نسخهٔ ذخیره‌شده استفاده می‌کند. برای ساعت‌بندی جدید، طرح جدید بسازید.")
	}
	rows, e := tx.QueryContext(ctx, `SELECT id,title,code,active AND deleted_at IS NULL FROM education_classes WHERE center=$1 AND year_id::text=$2 AND id::text=ANY($3::text[]) ORDER BY title,id`, c, v.YearID, pq.Array(v.ClassIDs))
	if e != nil {
		return out, e
	}
	for rows.Next() {
		var x Choice
		if e = rows.Scan(&x.ID, &x.Title, &x.Detail, &x.Active); e != nil {
			rows.Close()
			return out, e
		}
		x.ClassID = x.ID
		out.Classes = append(out.Classes, x)
		if !x.Active {
			block("", "", "class.inactive", "کلاس «"+x.Title+"» غیرفعال یا حذف شده است.")
		}
	}
	e = rows.Err()
	rows.Close()
	if e != nil {
		return out, e
	}
	if len(out.Classes) != len(v.ClassIDs) {
		return out, Invalid
	}
	referenced := []string{}
	for _, x := range v.Entries {
		referenced = append(referenced, x.OfferingID)
	}
	for _, g := range v.Goals {
		referenced = append(referenced, g.OfferingID)
	}
	rows, e = tx.QueryContext(ctx, `SELECT o.id,o.title,k.title,o.active AND o.deleted_at IS NULL,o.class_id,o.preferred_space_id,s.title,o.theory_minutes,o.practical_minutes,o.period_id::text=$3 FROM education_offerings o JOIN education_classes k ON k.center=o.center AND k.id=o.class_id JOIN education_spaces s ON s.center=o.center AND s.id=o.preferred_space_id WHERE o.center=$1 AND o.year_id::text=$2 AND ((o.period_id::text=$3 AND o.class_id::text=ANY($4::text[])) OR o.id::text=ANY($5::text[])) ORDER BY o.title,o.id`, c, v.YearID, v.Pattern.PeriodID, pq.Array(v.ClassIDs), pq.Array(referenced))
	if e != nil {
		return out, e
	}
	offering := map[string]Choice{}
	offeringPeriod := map[string]bool{}
	for rows.Next() {
		var x Choice
		var samePeriod bool
		if e = rows.Scan(&x.ID, &x.Title, &x.Detail, &x.Active, &x.ClassID, &x.SpaceID, &x.SpaceTitle, &x.TheoryMinutes, &x.PracticalMinutes, &samePeriod); e != nil {
			rows.Close()
			return out, e
		}
		offering[x.ID] = x
		offeringPeriod[x.ID] = samePeriod
		out.Offerings = append(out.Offerings, x)
	}
	e = rows.Err()
	rows.Close()
	if e != nil {
		return out, e
	}
	spaceIDs, teacherIDs := []string{}, []string{}
	for _, x := range v.Entries {
		spaceIDs = append(spaceIDs, x.SpaceID)
		teacherIDs = append(teacherIDs, x.InstructorIDs...)
	}
	rows, e = tx.QueryContext(ctx, "SELECT id,title,active AND deleted_at IS NULL FROM education_spaces WHERE center=$1 AND id::text=ANY($2::text[]) ORDER BY title,id", c, pq.Array(spaceIDs))
	if e != nil {
		return out, e
	}
	for rows.Next() {
		var x Choice
		if e = rows.Scan(&x.ID, &x.Title, &x.Active); e != nil {
			rows.Close()
			return out, e
		}
		out.Spaces = append(out.Spaces, x)
	}
	e = rows.Err()
	rows.Close()
	if e != nil {
		return out, e
	}
	type teacher struct {
		account       int64
		daily, weekly int
		name          string
	}
	teachers := map[string]teacher{}
	rows, e = tx.QueryContext(ctx, `SELECT i.id,a.display_name,m.active AND m.deleted_at IS NULL AND m.role='teacher' AND i.deleted_at IS NULL,i.account_id,i.daily_minutes,i.weekly_minutes FROM education_instructors i JOIN accounts a ON a.id=i.account_id JOIN memberships m ON m.center=i.center AND m.account_id=i.account_id WHERE i.center=$1 AND i.year_id::text=$2 AND i.id::text=ANY($3::text[]) ORDER BY a.display_name,i.id`, c, v.YearID, pq.Array(teacherIDs))
	if e != nil {
		return out, e
	}
	for rows.Next() {
		var x Choice
		var t teacher
		if e = rows.Scan(&x.ID, &x.Title, &x.Active, &t.account, &t.daily, &t.weekly); e != nil {
			rows.Close()
			return out, e
		}
		t.name = x.Title
		teachers[x.ID] = t
		out.Instructors = append(out.Instructors, x)
	}
	e = rows.Err()
	rows.Close()
	if e != nil {
		return out, e
	}
	windows := map[string]Window{}
	weeklyLoad := map[int64]int{}
	dailyLoad := map[string]int{}
	minutes := map[string]int{}
	kindMinutes := map[string]int{}
	for _, x := range v.Entries {
		w, e := Resolve(v.Pattern, x.SlotIDs)
		if e != nil {
			return out, e
		}
		windows[x.ID] = w
		o, ok := offering[x.OfferingID]
		if !ok || o.ClassID != x.ClassID || !offeringPeriod[x.OfferingID] {
			block(x.ID, "", "offering.changed", "ارائهٔ انتخاب‌شده دیگر با کلاس یا دورهٔ طرح سازگار نیست؛ جلسه را اصلاح کنید.")
			continue
		}
		minutes[x.OfferingID] += w.Minutes
		kindMinutes[x.OfferingID+"/"+x.LessonKind] += w.Minutes
		// Reuse the dated-session resource/qualification rules in weekly preview mode;
		// weekly aggregate loads and overlaps are evaluated below, not against dates.
		report, e := sessions.InspectWeekly(ctx, tx, c, sessions.Input{YearID: v.YearID, OfferingID: x.OfferingID, SpaceID: x.SpaceID, Date: v.Pattern.StartsOn, StartMinute: w.Start, EndMinute: w.End, LessonKind: x.LessonKind, InstructorIDs: x.InstructorIDs, Enabled: true}, sessions.WeeklyWindow{Weekday: w.Day, TeachingMinutes: w.Minutes})
		if e != nil {
			return out, e
		}
		for _, issue := range report.Blockers {
			block(x.ID, "", issue.Code, issue.Message)
		}
		for _, id := range x.InstructorIDs {
			t, ok := teachers[id]
			if !ok {
				return out, Invalid
			}
			weeklyLoad[t.account] += w.Minutes
			dailyLoad[fmt.Sprintf("%d/%d", t.account, w.Day)] += w.Minutes
		}
	}
	for _, x := range v.Entries {
		w := windows[x.ID]
		for _, id := range x.InstructorIDs {
			t := teachers[id]
			if weeklyLoad[t.account] > t.weekly {
				block(x.ID, "", "instructor.weekly", fmt.Sprintf("مجموع هفتگی «%s» %d دقیقه است و از سقف %d دقیقه بیشتر است.", t.name, weeklyLoad[t.account], t.weekly))
			}
			if dailyLoad[fmt.Sprintf("%d/%d", t.account, w.Day)] > t.daily {
				block(x.ID, "", "instructor.daily", "سقف تدریس روزانهٔ «"+t.name+"» رعایت نشده است.")
			}
		}
	}
	for i, a := range v.Entries {
		wa := windows[a.ID]
		for _, b := range v.Entries[i+1:] {
			wb := windows[b.ID]
			if wa.Day != wb.Day || wa.Start >= wb.End || wb.Start >= wa.End {
				continue
			}
			issues := []struct {
				yes           bool
				code, message string
			}{{a.ClassID == b.ClassID, "overlap.class", "کلاس در دو جلسهٔ هم‌زمان قرار گرفته است."}, {a.SpaceID == b.SpaceID, "overlap.space", "فضای برگزاری هم‌زمان به دو جلسه اختصاص یافته است."}}
			shared := false
			for _, ta := range a.InstructorIDs {
				for _, tb := range b.InstructorIDs {
					if teachers[ta].account == teachers[tb].account {
						shared = true
					}
				}
			}
			issues = append(issues, struct {
				yes           bool
				code, message string
			}{shared, "overlap.instructor", "دبیر در دو جلسهٔ هم‌زمان قرار گرفته است."})
			for _, issue := range issues {
				if issue.yes {
					block(a.ID, b.ID, issue.code, issue.message)
					block(b.ID, a.ID, issue.code, issue.message)
				}
			}
		}
	}
	goals := map[string]int{}
	for _, g := range v.Goals {
		if _, ok := offering[g.OfferingID]; !ok {
			return out, Invalid
		}
		goals[g.OfferingID] = g.Minutes
	}
	for _, o := range out.Offerings {
		if !o.Active && minutes[o.ID] == 0 {
			continue
		}
		p := Progress{OfferingID: o.ID, Title: o.Title, ClassID: o.ClassID, ClassTitle: o.Detail, WeeklyMinutes: minutes[o.ID], GoalMinutes: goals[o.ID], ApprovedMinutes: o.TheoryMinutes + o.PracticalMinutes}
		out.Report.Progress = append(out.Report.Progress, p)
		if p.GoalMinutes > 0 && p.WeeklyMinutes != p.GoalMinutes {
			warn("", "goal.incomplete", "ساعت هفتگی «"+p.Title+"» با هدف تعیین‌شده برابر نیست.")
		}
		if p.GoalMinutes == 0 {
			warn("", "goal.unset", "هدف هفتگی «"+p.Title+"» تعیین نشده است؛ ماندهٔ هفتگی قابل محاسبه نیست.")
		}
		if kindMinutes[o.ID+"/theory"] > o.TheoryMinutes || kindMinutes[o.ID+"/practical"] > o.PracticalMinutes {
			block("", "", "hours.exceeded", "تخصیص یک هفتهٔ «"+o.Title+"» از ساعت مصوب آن نوع درس در کل دوره بیشتر است.")
		}
	}
	if !v.Active {
		warn("", "plan.inactive", "این طرح غیرفعال است.")
	}
	warn("", "draft.unpublished", "طرح هفتگی رزرو یا منتشر نشده است. تعطیلات، استثناهای تاریخ‌دار و هنرجویان مشترک هنگام تبدیل به جلسات واقعی بررسی خواهند شد.")
	out.Report.Feasible = len(out.Report.Blockers) == 0
	return out, nil
}
