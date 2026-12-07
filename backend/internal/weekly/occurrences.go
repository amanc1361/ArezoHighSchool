package weekly

import (
	"arezo/internal/calendar"
	"arezo/internal/sessions"
	"context"
	"database/sql"
	"fmt"
	"github.com/lib/pq"
	"sort"
	"time"
)

// OccurrencePreview is deliberately read-only. Only rows on the requested page
// are feasibility-checked; totals never imply an entire range is ready to publish.
type PreviewQuery struct {
	ExpectedRevision int    `json:"expectedRevision"`
	StartsOn         string `json:"startsOn"`
	EndsOn           string `json:"endsOn"`
	Page             int    `json:"page"`
}
type Occurrence struct {
	EntryID          string           `json:"entryId"`
	Date             string           `json:"date"`
	StartMinute      int              `json:"startMinute"`
	EndMinute        int              `json:"endMinute"`
	TeachingMinutes  int              `json:"teachingMinutes"`
	ClassTitle       string           `json:"classTitle"`
	OfferingTitle    string           `json:"offeringTitle"`
	SpaceTitle       string           `json:"spaceTitle"`
	InstructorTitles []string         `json:"instructorTitles"`
	LessonKind       string           `json:"lessonKind"`
	Status           string           `json:"status"`
	SkipReason       string           `json:"skipReason"`
	Participants     int              `json:"participants"`
	Blockers         []sessions.Issue `json:"blockers"`
	Warnings         []sessions.Issue `json:"warnings"`
}
type OccurrencePreview struct {
	PlanID          string       `json:"planId"`
	Revision        int          `json:"revision"`
	StartsOn        string       `json:"startsOn"`
	EndsOn          string       `json:"endsOn"`
	Timezone        string       `json:"timezone"`
	CheckedAt       string       `json:"checkedAt"`
	Items           []Occurrence `json:"items"`
	Total           int          `json:"total"`
	Skipped         int          `json:"skipped"`
	TeachingMinutes int          `json:"teachingMinutes"`
	Page            int          `json:"page"`
	PageSize        int          `json:"pageSize"`
	PlanBlockers    []Issue      `json:"planBlockers"`
	PlanWarnings    []Issue      `json:"planWarnings"`
}
type generated struct {
	entry  Entry
	window Window
	date   string
	week   string
	skip   string
}

func expand(v Record, start, end time.Time) ([]generated, error) {
	out := []generated{}
	windows := map[string]Window{}
	for _, e := range v.Entries {
		w, err := Resolve(v.Pattern, e.SlotIDs)
		if err != nil {
			return out, err
		}
		windows[e.ID] = w
	}
	for date := start; !date.After(end); date = date.AddDate(0, 0, 1) {
		week := date.AddDate(0, 0, -((int(date.Weekday()) + 1) % 7)).Format("2006-01-02")
		for _, e := range v.Entries {
			w := windows[e.ID]
			if w.Day == int(date.Weekday()) {
				out = append(out, generated{entry: e, window: w, date: date.Format("2006-01-02"), week: week})
			}
		}
	}
	sort.Slice(out, func(i, j int) bool {
		a, b := out[i], out[j]
		if a.date != b.date {
			return a.date < b.date
		}
		if a.window.Start != b.window.Start {
			return a.window.Start < b.window.Start
		}
		if a.entry.ClassID != b.entry.ClassID {
			return a.entry.ClassID < b.entry.ClassID
		}
		return a.entry.ID < b.entry.ID
	})
	return out, nil
}
func (s Service) Preview(ctx context.Context, h []byte, c, id string, q PreviewQuery) (OccurrencePreview, error) {
	start, e := time.Parse("2006-01-02", q.StartsOn)
	if e != nil {
		return OccurrencePreview{}, Invalid
	}
	end, e := time.Parse("2006-01-02", q.EndsOn)
	if e != nil || start.After(end) || end.Sub(start) > 365*24*time.Hour || !uuid.MatchString(id) || q.ExpectedRevision < 1 {
		return OccurrencePreview{}, Invalid
	}
	q.Page = normalize(Query{Page: q.Page}).Page
	return s.Repository.Preview(ctx, h, c, id, q)
}
func (s Postgres) Preview(ctx context.Context, h []byte, c, id string, q PreviewQuery) (out OccurrencePreview, result error) {
	tx, e := s.DB.BeginTx(ctx, &sql.TxOptions{Isolation: sql.LevelRepeatableRead})
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	if _, e = reader(ctx, tx, h, c); e != nil {
		return out, e
	}
	return previewInTx(ctx, tx, c, id, q, false)
}
func previewInTx(ctx context.Context, tx *sql.Tx, c, id string, q PreviewQuery, allPages bool) (OccurrencePreview, error) {
	out := OccurrencePreview{Items: []Occurrence{}, PlanID: id, Revision: q.ExpectedRevision, StartsOn: q.StartsOn, EndsOn: q.EndsOn, CheckedAt: time.Now().UTC().Format(time.RFC3339), Page: q.Page, PageSize: 40}
	v, e := load(ctx, tx, c, id, false)
	if e != nil {
		return out, e
	}
	if v.Revision != q.ExpectedRevision {
		return out, Conflict
	}
	if q.StartsOn < v.Pattern.StartsOn || q.EndsOn > v.Pattern.EndsOn {
		return out, RuleError{"بازهٔ پیش‌نمایش باید داخل اعتبار ساعت‌بندی ذخیره‌شده باشد."}
	}
	detail, e := inspect(ctx, tx, c, v)
	if e != nil {
		return out, e
	}
	out.PlanBlockers = detail.Report.Blockers
	out.PlanWarnings = detail.Report.Warnings
	if !v.Active {
		out.PlanBlockers = append(out.PlanBlockers, Issue{Code: "plan.inactive", Message: "طرح غیرفعال است؛ پیش از انتشار آینده باید فعال و بازبینی شود."})
	}
	if e = tx.QueryRowContext(ctx, "SELECT timezone FROM centers WHERE slug=$1", c).Scan(&out.Timezone); e != nil {
		return out, e
	}
	start, _ := time.Parse("2006-01-02", q.StartsOn)
	end, _ := time.Parse("2006-01-02", q.EndsOn)
	all, e := expand(v, start, end)
	if e != nil {
		return out, e
	}
	out.Total = len(all)
	// Only explicit all-day center holidays skip generation. Room/teacher blocks
	// and partial-day closures remain visible blockers; no official dates inferred.
	closed, e := calendar.FullDayClosures(ctx, tx, c, v.YearID, q.StartsOn, q.EndsOn)
	if e != nil {
		return out, e
	}
	courseLoad := map[string]int{}
	daily := map[string]int{}
	weekly := map[string]int{}
	for i := range all {
		x := &all[i]
		for _, cl := range closed {
			if x.date >= cl.StartsOn && x.date <= cl.EndsOn {
				if x.skip != "" {
					x.skip += "، "
				}
				x.skip += cl.Title
			}
		}
		if x.skip != "" {
			out.Skipped++
			continue
		}
		out.TeachingMinutes += x.window.Minutes
		courseLoad[x.entry.OfferingID+"/"+x.entry.LessonKind] += x.window.Minutes
		for _, teacher := range x.entry.InstructorIDs {
			daily[teacher+"/"+x.date] += x.window.Minutes
			weekly[teacher+"/"+x.week] += x.window.Minutes
		}
	}
	students, e := previewStudents(ctx, tx, c, v, q)
	if e != nil {
		return out, e
	}
	names := map[string]string{}
	for _, items := range [][]Choice{detail.Classes, detail.Offerings, detail.Spaces, detail.Instructors} {
		for _, item := range items {
			names[item.ID] = item.Title
		}
	}
	if allPages {
		out.Page = 1
		out.PageSize = len(all)
		q.Page = 1
	}
	from := (q.Page - 1) * out.PageSize
	if from >= len(all) {
		return out, nil
	}
	to := from + out.PageSize
	if to > len(all) {
		to = len(all)
	}
	for _, x := range all[from:to] {
		row := Occurrence{EntryID: x.entry.ID, Date: x.date, StartMinute: x.window.Start, EndMinute: x.window.End, TeachingMinutes: x.window.Minutes, ClassTitle: names[x.entry.ClassID], OfferingTitle: names[x.entry.OfferingID], SpaceTitle: names[x.entry.SpaceID], InstructorTitles: []string{}, LessonKind: x.entry.LessonKind, SkipReason: x.skip, Blockers: []sessions.Issue{}, Warnings: []sessions.Issue{}}
		for _, teacher := range x.entry.InstructorIDs {
			row.InstructorTitles = append(row.InstructorTitles, names[teacher])
		}
		if x.skip != "" {
			row.Status = "skipped"
			out.Items = append(out.Items, row)
			continue
		}
		loads := map[string]sessions.DraftLoad{}
		for _, teacher := range x.entry.InstructorIDs {
			loads[teacher] = sessions.DraftLoad{DailyMinutes: daily[teacher+"/"+x.date] - x.window.Minutes, WeeklyMinutes: weekly[teacher+"/"+x.week] - x.window.Minutes}
		}
		report, e := sessions.InspectDated(ctx, tx, c, sessions.Input{YearID: v.YearID, OfferingID: x.entry.OfferingID, SpaceID: x.entry.SpaceID, Date: x.date, StartMinute: x.window.Start, EndMinute: x.window.End, InstructorIDs: x.entry.InstructorIDs, LessonKind: x.entry.LessonKind, Enabled: true}, sessions.DatedWindow{TeachingMinutes: x.window.Minutes, OtherOfferingMinutes: courseLoad[x.entry.OfferingID+"/"+x.entry.LessonKind] - x.window.Minutes, Instructors: loads})
		if e != nil {
			return out, e
		}
		row.Blockers = report.Blockers
		row.Warnings = report.Warnings
		row.Participants = report.Participants
		for _, other := range all {
			if other.date != x.date || other.entry.ID == x.entry.ID || other.skip != "" || x.window.Start >= other.window.End || other.window.Start >= x.window.End {
				continue
			}
			if other.entry.ClassID == x.entry.ClassID {
				row.Blockers = append(row.Blockers, sessions.Issue{Code: "generated.class", Message: "کلاس با جلسهٔ تولیدشدهٔ «" + names[other.entry.OfferingID] + "» هم‌زمان است."})
			}
			if other.entry.SpaceID == x.entry.SpaceID {
				row.Blockers = append(row.Blockers, sessions.Issue{Code: "generated.space", Message: "فضا با جلسهٔ تولیدشدهٔ «" + names[other.entry.OfferingID] + "» هم‌زمان است."})
			}
			sharedTeacher := false
			for _, teacher := range x.entry.InstructorIDs {
				for _, t := range other.entry.InstructorIDs {
					if teacher == t {
						sharedTeacher = true
					}
				}
			}
			if sharedTeacher {
				row.Blockers = append(row.Blockers, sessions.Issue{Code: "generated.instructor", Message: "دبیر با جلسهٔ تولیدشدهٔ «" + names[other.entry.OfferingID] + "» هم‌زمان است."})
			}
			common := students.common(x.entry.OfferingID, other.entry.OfferingID, x.date)
			if common > 0 {
				row.Blockers = append(row.Blockers, sessions.Issue{Code: "generated.students", Message: fmt.Sprintf("%d هنرجوی مشترک با جلسهٔ تولیدشدهٔ «%s» در این تاریخ هم‌زمان هستند.", common, names[other.entry.OfferingID])})
			}
		}
		row.Status = "checked"
		if len(row.Blockers) > 0 {
			row.Status = "blocked"
		}
		out.Items = append(out.Items, row)
	}
	return out, nil
}

// Names and private enrollment notes never enter the preview's student set.
type datedStudent struct {
	account    int64
	start, end string
}
type studentIndex map[string][]datedStudent

func (s studentIndex) common(a, b, date string) int {
	set := map[int64]bool{}
	for _, x := range s[a] {
		if x.start <= date && x.end >= date {
			set[x.account] = true
		}
	}
	seen := map[int64]bool{}
	for _, x := range s[b] {
		if set[x.account] && x.start <= date && x.end >= date {
			seen[x.account] = true
		}
	}
	return len(seen)
}
func previewStudents(ctx context.Context, tx *sql.Tx, c string, v Record, q PreviewQuery) (studentIndex, error) {
	out := studentIndex{}
	ids := []string{}
	for _, x := range v.Entries {
		ids = append(ids, x.OfferingID)
	}
	rows, e := tx.QueryContext(ctx, `SELECT DISTINCT u.offering_id,e.account_id,greatest(u.starts_on,cm.starts_on,e.starts_on)::text,least(u.ends_on,cm.ends_on,e.ends_on)::text FROM student_unit_selections u JOIN student_enrollments e ON e.center=u.center AND e.id=u.enrollment_id JOIN student_class_memberships cm ON cm.center=u.center AND cm.id=u.membership_id JOIN memberships m ON m.center=e.center AND m.account_id=e.account_id JOIN roles r ON r.code=m.role WHERE u.center=$1 AND u.offering_id::text=ANY($2::text[]) AND u.deleted_at IS NULL AND e.deleted_at IS NULL AND cm.deleted_at IS NULL AND m.active AND m.deleted_at IS NULL AND m.role='student' AND r.deleted_at IS NULL AND greatest(u.starts_on,cm.starts_on,e.starts_on)<=$4::date AND least(u.ends_on,cm.ends_on,e.ends_on)>=$3::date`, c, pq.Array(ids), q.StartsOn, q.EndsOn)
	if e != nil {
		return out, e
	}
	defer rows.Close()
	for rows.Next() {
		var id string
		var x datedStudent
		if e = rows.Scan(&id, &x.account, &x.start, &x.end); e != nil {
			return out, e
		}
		out[id] = append(out[id], x)
	}
	return out, rows.Err()
}
