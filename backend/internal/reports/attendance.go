package reports

import (
	"arezo/internal/access"
	"context"
	"database/sql"
)

const attendanceMetrics = `count(id),count(*) FILTER(WHERE status='present'),count(*) FILTER(WHERE status='absent'),count(*) FILTER(WHERE status='late'),count(*) FILTER(WHERE status='excused'),count(*) FILTER(WHERE status='pending'),count(*) FILTER(WHERE status='upcoming'),count(*) FILTER(WHERE status='cancelled'),count(*) FILTER(WHERE status='not_held'),COALESCE(sum(teaching_minutes) FILTER(WHERE status IN('present','absent','late','excused')),0),COALESCE(sum(late_minutes),0),round(10000.0*count(*) FILTER(WHERE status IN('present','late'))/NULLIF(count(*) FILTER(WHERE status IN('present','absent','late','excused')),0))::int`

const attendanceStatusSQL = `CASE WHEN s.state='cancelled' THEN 'cancelled' WHEN s.starts_at>now() THEN 'upcoming' WHEN ar.state='finalized' AND ar.outcome='not_held' THEN 'not_held' WHEN ar.state='finalized' AND ar.outcome='held' AND m.status IN('present','absent','late','excused') THEN m.status ELSE 'pending' END`

func summaryDest(s *AttendanceSummary) []any {
	return []any{&s.Total, &s.Present, &s.Absent, &s.Late, &s.Excused, &s.Pending, &s.Upcoming, &s.Cancelled, &s.NotHeld, &s.MarkedMinutes, &s.LateMinutes, &s.PresencePercent}
}

func attendanceCTE() string {
	return `WITH report AS(SELECT s.id,s.session_date::text session_date,s.start_minute,s.end_minute,s.teaching_minutes,s.snapshot->>'offeringTitle' course_title,s.snapshot->>'classTitle' class_title,p.timezone,
 ` + attendanceStatusSQL + ` status,
 CASE WHEN s.state='scheduled' AND ar.state='finalized' AND ar.outcome='held' AND m.status='late' THEN m.late_minutes ELSE 0 END late_minutes,
 COALESCE((SELECT ch.action FROM calendar_session_changes ch WHERE ch.center=s.center AND ch.replacement_id=s.id),'') change_kind
 FROM calendar_published_sessions s JOIN calendar_published_students st ON st.center=s.center AND st.session_id=s.id JOIN calendar_publications p ON p.center=s.center AND p.id=s.publication_id JOIN education_offerings o ON o.center=s.center AND o.id=s.offering_id
 LEFT JOIN attendance_registers ar ON ar.center=s.center AND ar.session_id=s.id LEFT JOIN attendance_marks m ON m.center=s.center AND m.session_id=s.id AND m.account_id=st.account_id
 WHERE s.center=$1 AND st.account_id=$2 AND ` + courseAllowed + ` AND s.session_date BETWEEN $5::date AND $6::date AND ($7='' OR s.offering_id::text=$7) AND ($8='' OR s.year_id::text=$8) AND ($9='' OR s.class_id::text=$9)) `
}
func readAttendance(ctx context.Context, tx *sql.Tx, c string, a scope, q Query, all bool) (AttendanceReport, error) {
	out := AttendanceReport{Weeks: []AttendanceWeek{}, Authority: a.Authority, Query: q, Rows: Page[AttendanceRow]{Items: []AttendanceRow{}, Page: q.Page, PageSize: 30}, CheckedAt: timestamp()}
	if !a.Attendance {
		return out, access.Denied
	}
	q = clip(q, a)
	out.Query = q
	if q.StartsOn > q.EndsOn {
		return out, nil
	}
	cte := attendanceCTE()
	args := []any{c, a.ID, a.ActorID, a.Assigned, q.StartsOn, q.EndsOn, q.OfferingID, q.YearID, q.ClassID}
	e := tx.QueryRowContext(ctx, cte+"SELECT "+attendanceMetrics+" FROM report", args...).Scan(summaryDest(&out.Summary)...)
	if e != nil {
		return out, e
	}
	out.Labels, e = labelsForMatchedReport(ctx, tx, c, q.YearID, q.ClassID, q.OfferingID, q.Module, out.Summary.Total)
	if e != nil {
		return out, e
	}
	out.Weeks, e = readAttendanceWeeks(ctx, tx, cte, args)
	if e != nil {
		return out, e
	}
	args = append(args, q.Status)
	if e = tx.QueryRowContext(ctx, cte+"SELECT count(*) FROM report WHERE ($10='' OR status=$10)", args...).Scan(&out.Rows.Total); e != nil {
		return out, e
	}
	size, offset := 30, (q.Page-1)*30
	if all {
		if out.Rows.Total > 5000 {
			return out, Limit
		}
		size = 5000
		offset = 0
		out.Rows.Page = 1
		out.Rows.PageSize = 5000
	}
	rows, e := tx.QueryContext(ctx, cte+"SELECT id,session_date,start_minute,end_minute,teaching_minutes,course_title,class_title,timezone,status,late_minutes,change_kind FROM report WHERE ($10='' OR status=$10) ORDER BY session_date DESC,start_minute,id LIMIT $11 OFFSET $12", append(args, size, offset)...)
	if e != nil {
		return out, e
	}
	defer rows.Close()
	for rows.Next() {
		var v AttendanceRow
		if e = rows.Scan(&v.ID, &v.Date, &v.StartMinute, &v.EndMinute, &v.TeachingMinutes, &v.CourseTitle, &v.ClassTitle, &v.Timezone, &v.Status, &v.LateMinutes, &v.ChangeKind); e != nil {
			return out, e
		}
		out.Rows.Items = append(out.Rows.Items, v)
	}
	return out, rows.Err()
}
func (s Postgres) Attendance(ctx context.Context, h []byte, c, student string, family bool, q Query) (AttendanceReport, error) {
	tx, e := s.DB.BeginTx(ctx, &sql.TxOptions{Isolation: sql.LevelRepeatableRead})
	if e != nil {
		return AttendanceReport{}, e
	}
	defer tx.Rollback()
	a, e := resolve(ctx, tx, h, c, student, family)
	if e != nil {
		return AttendanceReport{}, e
	}
	return readAttendance(ctx, tx, c, a, q, false)
}
