package academy

import (
	"arezo/internal/calendar"
	"arezo/internal/sessions"
	"arezo/internal/weekly"
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"time"
)

type SessionInput struct {
	RequestID   string `json:"requestId"`
	Date        string `json:"date"`
	StartMinute int    `json:"startMinute"`
	EndMinute   int    `json:"endMinute"`
}
type Session struct {
	ID          string `json:"id"`
	CourseID    string `json:"courseId"`
	CourseTitle string `json:"courseTitle"`
	CourseType  string `json:"courseType"`
	Date        string `json:"date"`
	StartMinute int    `json:"startMinute"`
	EndMinute   int    `json:"endMinute"`
	Students    int    `json:"students"`
	State       string `json:"state"`
	IsMakeup    bool   `json:"isMakeup"`
	Remedy      string `json:"remedy"` // makeup|credit when academy-cancelled
}

func (s Store) Sessions(ctx context.Context, h []byte, c, id string) ([]Session, error) {
	out := []Session{}
	if !uuid.MatchString(id) {
		return out, Invalid
	}
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	if _, e = requireAcademy(ctx, tx, h, c, "education.view"); e != nil {
		return out, e
	}
	rows, e := tx.QueryContext(ctx, sessionQuery+` WHERE ac.center=$1 AND ac.id::text=$2 ORDER BY ps.session_date DESC,ps.start_minute DESC LIMIT 300`, c, id)
	if e != nil {
		return out, e
	}
	defer rows.Close()
	for rows.Next() {
		var v Session
		if e = scanSession(rows, &v); e != nil {
			return out, e
		}
		out = append(out, v)
	}
	return out, rows.Err()
}

const sessionQuery = `SELECT ps.id::text,ac.id::text,ac.title,ac.course_type,ps.session_date::text,ps.start_minute,ps.end_minute,ps.state,
 (SELECT count(*) FROM calendar_published_students p WHERE p.center=ps.center AND p.session_id=ps.id)::int,
 EXISTS(SELECT FROM calendar_session_changes ch WHERE ch.center=ps.center AND ch.replacement_id=ps.id AND ch.action='makeup'),
 coalesce((SELECT remedy FROM academy_session_credits cr WHERE cr.center=ps.center AND cr.session_id=ps.id LIMIT 1),'')
 FROM academy_courses ac JOIN calendar_published_sessions ps ON ps.center=ac.center AND ps.offering_id=ac.offering_id`

func scanSession(rows interface{ Scan(...any) error }, v *Session) error {
	return rows.Scan(&v.ID, &v.CourseID, &v.CourseTitle, &v.CourseType, &v.Date, &v.StartMinute, &v.EndMinute, &v.State, &v.Students, &v.IsMakeup, &v.Remedy)
}

// AllSessions feeds the sessions tab across every course.
func (s Store) AllSessions(ctx context.Context, h []byte, c string) ([]Session, error) {
	out := []Session{}
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	if _, e = requireAcademy(ctx, tx, h, c, "education.view"); e != nil {
		return out, e
	}
	rows, e := tx.QueryContext(ctx, sessionQuery+` WHERE ac.center=$1 AND ac.archived_at IS NULL ORDER BY ps.session_date DESC,ps.start_minute DESC LIMIT 500`, c)
	if e != nil {
		return out, e
	}
	defer rows.Close()
	for rows.Next() {
		var v Session
		if e = scanSession(rows, &v); e != nil {
			return out, e
		}
		out = append(out, v)
	}
	return out, rows.Err()
}

type RecurringInput struct {
	RequestID   string `json:"requestId"`
	Weekdays    []int  `json:"weekdays"`
	FromDate    string `json:"fromDate"`
	ToDate      string `json:"toDate"`
	StartMinute int    `json:"startMinute"`
	EndMinute   int    `json:"endMinute"`
}
type RecurringResult struct {
	Created []Session `json:"created"`
	Skipped []struct {
		Date   string `json:"date"`
		Reason string `json:"reason"`
	} `json:"skipped"`
}

// CreateRecurringSessions generates sessions on the chosen weekdays; a date
// that conflicts is skipped and reported instead of failing the whole batch.
func (s Store) CreateRecurringSessions(ctx context.Context, h []byte, c, id string, v RecurringInput) (RecurringResult, error) {
	out := RecurringResult{Created: []Session{}}
	out.Skipped = []struct {
		Date   string `json:"date"`
		Reason string `json:"reason"`
	}{}
	dates := RecurringDates(v.Weekdays, v.FromDate, v.ToDate, 200)
	if !uuid.MatchString(id) || !uuid.MatchString(v.RequestID) || len(dates) == 0 ||
		v.StartMinute < 0 || v.EndMinute > 1440 || v.EndMinute-v.StartMinute < 30 || v.EndMinute-v.StartMinute > 240 {
		return out, Invalid
	}
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	for _, date := range dates {
		if _, e = tx.ExecContext(ctx, `SAVEPOINT academy_recurring`); e != nil {
			return out, e
		}
		session, err := s.createSessionTx(ctx, tx, h, c, id, SessionInput{
			RequestID: deterministicUUID(v.RequestID + ":" + date), Date: date,
			StartMinute: v.StartMinute, EndMinute: v.EndMinute})
		if err != nil {
			if _, e = tx.ExecContext(ctx, `ROLLBACK TO SAVEPOINT academy_recurring`); e != nil {
				return out, e
			}
			reason := "ثبت این جلسه ممکن نشد."
			var rule RuleError
			if ok := errorAsRule(err, &rule); ok {
				reason = rule.Message
			}
			out.Skipped = append(out.Skipped, struct {
				Date   string `json:"date"`
				Reason string `json:"reason"`
			}{date, reason})
			continue
		}
		if _, e = tx.ExecContext(ctx, `RELEASE SAVEPOINT academy_recurring`); e != nil {
			return out, e
		}
		out.Created = append(out.Created, session)
	}
	return out, mapError(tx.Commit())
}

func errorAsRule(err error, target *RuleError) bool {
	if rule, ok := err.(RuleError); ok {
		*target = rule
		return true
	}
	return false
}

func (s Store) CreateSession(ctx context.Context, h []byte, c, id string, v SessionInput) (Session, error) {
	out := Session{}
	if !uuid.MatchString(id) || !uuid.MatchString(v.RequestID) || !validDate(v.Date) || v.StartMinute < 0 || v.EndMinute > 1440 || v.EndMinute-v.StartMinute < 30 || v.EndMinute-v.StartMinute > 240 {
		return out, Invalid
	}
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	out, e = s.createSessionTx(ctx, tx, h, c, id, v)
	if e != nil {
		return out, e
	}
	return out, mapError(tx.Commit())
}

func (s Store) createSessionTx(ctx context.Context, tx *sql.Tx, h []byte, c, id string, v SessionInput) (Session, error) {
	out := Session{}
	if !uuid.MatchString(id) || !uuid.MatchString(v.RequestID) || !validDate(v.Date) || v.StartMinute < 0 || v.EndMinute > 1440 || v.EndMinute-v.StartMinute < 30 || v.EndMinute-v.StartMinute > 240 {
		return out, Invalid
	}
	a, e := requireAcademy(ctx, tx, h, c, "calendar.publications.publish")
	if e != nil {
		return out, e
	}
	if _, e = requireAcademy(ctx, tx, h, c, "education.manage"); e != nil {
		return out, e
	}
	if _, e = tx.ExecContext(ctx, `SELECT pg_advisory_xact_lock(hashtext($1))`, c+":calendar:publication"); e != nil {
		return out, e
	}
	if _, e = tx.ExecContext(ctx, weekly.PublicationSourceLocks); e != nil {
		return out, e
	}
	var year, off, plan, startDate, endDate, title, group, room, teacher, teacherName, zone string
	var account int64
	e = tx.QueryRowContext(ctx, `SELECT ac.year_id::text,ac.offering_id::text,ac.session_plan_id::text,ac.starts_on::text,ac.ends_on::text,ac.title,o.class_id::text,o.preferred_space_id::text,i.id::text,a.display_name,i.account_id,centers.timezone
 FROM academy_courses ac JOIN education_offerings o ON o.center=ac.center AND o.id=ac.offering_id JOIN education_offering_instructors oi ON oi.center=o.center AND oi.offering_id=o.id JOIN education_instructors i ON i.center=oi.center AND i.id=oi.instructor_id JOIN accounts a ON a.id=i.account_id JOIN centers ON centers.slug=ac.center WHERE ac.center=$1 AND ac.id::text=$2 FOR SHARE OF ac,o,i`, c, id).Scan(&year, &off, &plan, &startDate, &endDate, &title, &group, &room, &teacher, &teacherName, &account, &zone)
	if e != nil {
		return out, mapError(e)
	}
	if v.Date < startDate || v.Date > endDate {
		return out, Invalid
	}
	var archived bool
	if e = tx.QueryRowContext(ctx, `SELECT archived_at IS NOT NULL FROM academy_courses WHERE center=$1 AND id::text=$2`, c, id).Scan(&archived); e != nil {
		return out, mapError(e)
	}
	if archived {
		return out, RuleError{Message: "این دوره بایگانی شده است و جلسهٔ تازه ندارد."}
	}
	hash := fingerprint(struct {
		Course string
		Input  SessionInput
	}{id, v})
	var prior []byte
	e = tx.QueryRowContext(ctx, `SELECT session_id::text,fingerprint FROM academy_session_requests WHERE center=$1 AND actor_id=$2 AND request_id=$3`, c, a.ID, v.RequestID).Scan(&out.ID, &prior)
	if e == nil {
		if string(prior) != string(hash) {
			return Session{}, Conflict
		}
		return sessionByID(ctx, tx, c, out.ID)
	}
	if e != sql.ErrNoRows {
		return out, e
	}
	var planned, existing int
	if e = tx.QueryRowContext(ctx, `SELECT ac.session_count,(SELECT count(*) FROM calendar_published_sessions ps WHERE ps.center=ac.center AND ps.offering_id=ac.offering_id AND ps.state='scheduled') FROM academy_courses ac WHERE ac.center=$1 AND ac.id::text=$2`, c, id).Scan(&planned, &existing); e != nil {
		return out, mapError(e)
	}
	if existing >= planned {
		return out, RuleError{Message: "تعداد جلسات دوره تکمیل شده است."}
	}
	start, e := calendar.LocalInstant(v.Date, v.StartMinute, zone)
	if e != nil {
		return out, Invalid
	}
	end, e := calendar.LocalInstant(v.Date, v.EndMinute, zone)
	if e != nil || !end.After(start) || !start.After(time.Now()) {
		return out, Invalid
	}
	var studentIDs []int64
	rows, e := tx.QueryContext(ctx, `SELECT DISTINCT e.account_id FROM student_unit_selections u JOIN student_enrollments e ON e.center=u.center AND e.id=u.enrollment_id JOIN student_class_memberships cm ON cm.center=u.center AND cm.id=u.membership_id JOIN memberships m ON m.center=e.center AND m.account_id=e.account_id WHERE u.center=$1 AND u.offering_id=$2 AND $3::date BETWEEN u.starts_on AND u.ends_on AND $3::date BETWEEN cm.starts_on AND cm.ends_on AND $3::date BETWEEN e.starts_on AND e.ends_on AND u.deleted_at IS NULL AND e.deleted_at IS NULL AND cm.deleted_at IS NULL AND m.role='student' AND m.active AND m.deleted_at IS NULL ORDER BY e.account_id`, c, off, v.Date)
	if e != nil {
		return out, e
	}
	for rows.Next() {
		var student int64
		if e = rows.Scan(&student); e != nil {
			rows.Close()
			return out, e
		}
		studentIDs = append(studentIDs, student)
	}
	e = rows.Err()
	rows.Close()
	if e != nil {
		return out, e
	}
	if len(studentIDs) == 0 {
		return out, Invalid
	}
	report, e := sessions.InspectDated(ctx, tx, c, sessions.Input{
		YearID: year, OfferingID: off, SpaceID: room, Date: v.Date,
		StartMinute: v.StartMinute, EndMinute: v.EndMinute, LessonKind: "theory",
		InstructorIDs: []string{teacher}, Enabled: true,
	}, sessions.DatedWindow{TeachingMinutes: v.EndMinute - v.StartMinute, FrozenStudents: &studentIDs})
	if e != nil {
		return out, e
	}
	if !report.Feasible {
		return out, RuleError{report.Blockers[0].Message}
	}
	var publication, entry string
	e = tx.QueryRowContext(ctx, `SELECT gen_random_uuid()::text`).Scan(&entry)
	if e != nil {
		return out, e
	}
	planSnapshot, _ := json.Marshal(map[string]any{"title": "جلسات " + title, "yearId": year, "entries": []any{map[string]any{"id": entry, "offeringId": off, "classId": group, "instructorIds": []string{teacher}}}})
	e = tx.QueryRowContext(ctx, `INSERT INTO calendar_publications(center,plan_id,year_id,title,plan_revision,plan_snapshot,starts_on,ends_on,timezone,actor_id,reason) VALUES($1,$2,$3,$4,1,$5,$6,$6,$7,$8,'جلسهٔ دورهٔ ماهور') RETURNING id::text`, c, plan, year, "جلسهٔ "+title, string(planSnapshot), v.Date, zone, a.ID).Scan(&publication)
	if e != nil {
		return out, mapError(e)
	}
	snapshot, _ := json.Marshal(map[string]any{"entryId": entry, "offeringTitle": title, "classTitle": title, "instructorTitles": []string{teacherName}, "date": v.Date, "startMinute": v.StartMinute, "endMinute": v.EndMinute, "teachingMinutes": v.EndMinute - v.StartMinute, "lessonKind": "theory", "participants": len(studentIDs), "status": "scheduled"})
	e = tx.QueryRowContext(ctx, `INSERT INTO calendar_published_sessions(center,publication_id,year_id,entry_id,offering_id,class_id,space_id,session_date,start_minute,end_minute,teaching_minutes,starts_at,ends_at,lesson_kind,snapshot) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'theory',$14) RETURNING id::text`, c, publication, year, entry, off, group, room, v.Date, v.StartMinute, v.EndMinute, v.EndMinute-v.StartMinute, start, end, string(snapshot)).Scan(&out.ID)
	if e != nil {
		return out, mapError(e)
	}
	reserve := func(kind, key string) error {
		_, err := tx.ExecContext(ctx, `INSERT INTO calendar_reservations(center,session_id,kind,resource_key,starts_at,ends_at) VALUES($1,$2,$3,$4,$5,$6)`, c, out.ID, kind, key, start, end)
		return mapError(err)
	}
	for _, pair := range [][2]string{{"class", group}, {"space", room}, {"instructor", fmt.Sprint(account)}} {
		if e = reserve(pair[0], pair[1]); e != nil {
			return out, e
		}
	}
	if _, e = tx.ExecContext(ctx, `INSERT INTO calendar_published_instructors(center,session_id,year_id,instructor_id,account_id) VALUES($1,$2,$3,$4,$5)`, c, out.ID, year, teacher, account); e != nil {
		return out, mapError(e)
	}
	for _, student := range studentIDs {
		_, e = tx.ExecContext(ctx, `INSERT INTO calendar_published_students(center,session_id,account_id) VALUES($1,$2,$3)`, c, out.ID, student)
		if e != nil {
			return out, mapError(e)
		}
		if e = reserve("student", fmt.Sprint(student)); e != nil {
			return out, e
		}
	}
	if _, e = tx.ExecContext(ctx, `INSERT INTO academy_session_requests(center,actor_id,request_id,course_id,session_id,fingerprint) VALUES($1,$2,$3,$4,$5,$6)`, c, a.ID, v.RequestID, id, out.ID, hash); e != nil {
		return out, mapError(e)
	}
	if _, e = tx.ExecContext(ctx, `INSERT INTO calendar_publication_events(center,publication_id,actor_id,action,reason,revision) VALUES($1,$2,$3,'publish','جلسهٔ دورهٔ ماهور',1)`, c, publication, a.ID); e != nil {
		return out, mapError(e)
	}
	out.CourseID = id
	out.CourseTitle = title
	out.Date = v.Date
	out.StartMinute = v.StartMinute
	out.EndMinute = v.EndMinute
	out.Students = len(studentIDs)
	out.State = "scheduled"
	return out, nil
}
func sessionByID(ctx context.Context, tx *sql.Tx, c, id string) (Session, error) {
	v := Session{}
	e := scanSession(tx.QueryRowContext(ctx, sessionQuery+` WHERE ps.center=$1 AND ps.id::text=$2`, c, id), &v)
	return v, mapError(e)
}
