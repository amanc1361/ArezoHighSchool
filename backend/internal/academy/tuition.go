package academy

import (
	"context"
	"database/sql"
	"sort"
	"strings"
	"time"

	"github.com/lib/pq"
)

// ---- Tuition calculation (pure, unit-tested) ----

// TuitionTerms are the manager-chosen enrollment terms. DiscountValue is
// basis points for "percent" (1000 = 10%) and rials for "amount".
type TuitionTerms struct {
	EnrolledOn        string   `json:"enrolledOn"`
	RemainingSessions int      `json:"remainingSessions"` // 0 = derive from held sessions
	DiscountKind      string   `json:"discountKind"`      // none|percent|amount
	DiscountValue     int64    `json:"discountValue"`
	PaymentKind       string   `json:"paymentKind"` // cash|installments
	InstallmentCount  int      `json:"installmentCount"`
	DueDates          []string `json:"dueDates"`
}

type InstallmentPlan struct {
	Position int    `json:"position"`
	Due      string `json:"due"`
	Amount   int64  `json:"amount"`
}

type TuitionQuote struct {
	CourseType        string            `json:"courseType"`
	EnrolledOn        string            `json:"enrolledOn"`
	TotalSessions     int               `json:"totalSessions"`
	HeldSessions      int               `json:"heldSessions"`
	RemainingSessions int               `json:"remainingSessions"`
	SessionFee        int64             `json:"sessionFee"`
	Gross             int64             `json:"gross"`
	DiscountKind      string            `json:"discountKind"`
	DiscountValue     int64             `json:"discountValue"`
	DiscountAmount    int64             `json:"discountAmount"`
	Net               int64             `json:"net"`
	PaymentKind       string            `json:"paymentKind"`
	Installments      []InstallmentPlan `json:"installments"`
}

// CalculateTuition: tuition = remaining sessions from the enrollment date
// (total minus sessions already held before that date) x per-session price,
// minus a percent or fixed discount, split cash or into dated installments.
func CalculateTuition(courseType string, totalSessions, heldSessions int, sessionFee int64, terms TuitionTerms) (TuitionQuote, error) {
	q := TuitionQuote{CourseType: courseType, EnrolledOn: terms.EnrolledOn,
		TotalSessions: totalSessions, HeldSessions: heldSessions, SessionFee: sessionFee,
		DiscountKind: terms.DiscountKind, DiscountValue: terms.DiscountValue, PaymentKind: terms.PaymentKind}
	if totalSessions < 1 || totalSessions > 10000 || sessionFee < 10 || sessionFee%10 != 0 || !validDate(terms.EnrolledOn) {
		return q, Invalid
	}
	if heldSessions < 0 {
		heldSessions = 0
	}
	q.HeldSessions = heldSessions
	remaining := totalSessions - heldSessions
	if terms.RemainingSessions != 0 {
		remaining = terms.RemainingSessions
	}
	if remaining < 1 || remaining > totalSessions {
		return q, RuleError{Message: "از این دوره جلسه‌ای باقی نمانده است؛ تاریخ ثبت‌نام یا تعداد جلسات باقی‌مانده را بررسی کنید."}
	}
	q.RemainingSessions = remaining
	q.Gross = int64(remaining) * sessionFee
	switch terms.DiscountKind {
	case "", "none":
		q.DiscountKind, q.DiscountValue, q.DiscountAmount = "none", 0, 0
	case "percent":
		if terms.DiscountValue < 1 || terms.DiscountValue > 9999 {
			return q, Invalid
		}
		q.DiscountAmount = q.Gross * terms.DiscountValue / 10000 / 10 * 10
	case "amount":
		if terms.DiscountValue < 10 || terms.DiscountValue%10 != 0 || terms.DiscountValue >= q.Gross {
			return q, RuleError{Message: "مبلغ تخفیف باید کمتر از شهریهٔ جلسات باقی‌مانده باشد."}
		}
		q.DiscountAmount = terms.DiscountValue
	default:
		return q, Invalid
	}
	if q.DiscountAmount >= q.Gross {
		return q, RuleError{Message: "تخفیف نمی‌تواند همهٔ شهریه را پوشش دهد."}
	}
	q.Net = q.Gross - q.DiscountAmount
	count := terms.InstallmentCount
	switch terms.PaymentKind {
	case "", "cash":
		q.PaymentKind, count = "cash", 1
	case "installments":
		if count < 2 || count > 36 {
			return q, RuleError{Message: "تعداد اقساط باید بین ۲ تا ۳۶ باشد."}
		}
	default:
		return q, Invalid
	}
	dues := terms.DueDates
	if len(dues) == 0 {
		// Default: first due on enrollment, then monthly.
		start, _ := time.Parse(time.DateOnly, terms.EnrolledOn)
		for i := 0; i < count; i++ {
			dues = append(dues, start.AddDate(0, i, 0).Format(time.DateOnly))
		}
	}
	if len(dues) != count {
		return q, RuleError{Message: "برای هر قسط یک تاریخ سررسید لازم است."}
	}
	for i, due := range dues {
		if !validDate(due) || (i > 0 && due <= dues[i-1]) {
			return q, RuleError{Message: "تاریخ‌های سررسید باید معتبر و به‌ترتیب باشند."}
		}
	}
	base := q.Net / int64(count) / 10 * 10
	if base < 10 {
		return q, RuleError{Message: "مبلغ هر قسط خیلی کم است؛ تعداد اقساط را کمتر کنید."}
	}
	for i := 0; i < count; i++ {
		amount := base
		if i == count-1 {
			amount = q.Net - base*int64(count-1)
		}
		q.Installments = append(q.Installments, InstallmentPlan{Position: i + 1, Due: dues[i], Amount: amount})
	}
	return q, nil
}

// PerSessionCredit is the value returned when the academy cancels a session:
// the trainee's net per-session price. Absence never earns this credit.
func PerSessionCredit(net int64, remainingSessions int, sessionFee int64) int64 {
	if remainingSessions > 0 && net > 0 {
		if v := net / int64(remainingSessions) / 10 * 10; v >= 10 {
			return v
		}
	}
	return sessionFee
}

func validCourseType(v string) bool {
	return v == "group" || v == "semi_private" || v == "private"
}

func courseTypeCapacityOK(courseType string, capacity int) bool {
	switch courseType {
	case "private":
		return capacity == 1
	case "semi_private":
		return capacity >= 2 && capacity <= 5
	default:
		return capacity >= 2 && capacity <= 10000
	}
}

func validWeekdays(days []int) bool {
	seen := map[int]bool{}
	for _, d := range days {
		if d < 0 || d > 6 || seen[d] {
			return false
		}
		seen[d] = true
	}
	return true
}

// RecurringDates lists session dates for the chosen weekdays (Go weekday:
// 0=Sunday..6=Saturday) inside [from,to], capped at limit.
func RecurringDates(weekdays []int, from, to string, limit int) []string {
	if !validWeekdays(weekdays) || len(weekdays) == 0 || !validDate(from) || !validDate(to) || from > to || limit < 1 {
		return nil
	}
	want := map[int]bool{}
	for _, d := range weekdays {
		want[d] = true
	}
	start, _ := time.Parse(time.DateOnly, from)
	end, _ := time.Parse(time.DateOnly, to)
	out := []string{}
	for day := start; !day.After(end) && len(out) < limit; day = day.AddDate(0, 0, 1) {
		if want[int(day.Weekday())] {
			out = append(out, day.Format(time.DateOnly))
		}
	}
	return out
}

// ---- Overview / trainees / finance read models ----

type Overview struct {
	ActiveCourses    int   `json:"activeCourses"`
	Trainees         int   `json:"trainees"`
	SessionsThisWeek int   `json:"sessionsThisWeek"`
	Outstanding      int64 `json:"outstanding"`
	Collected        int64 `json:"collected"`
	Credits          int64 `json:"credits"`
}

func (s Store) Overview(ctx context.Context, h []byte, c string) (Overview, error) {
	var out Overview
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	if _, e = requireAcademy(ctx, tx, h, c, "education.view"); e != nil {
		return out, e
	}
	if _, e = requireAcademy(ctx, tx, h, c, "finance.view"); e != nil {
		return out, e
	}
	e = tx.QueryRowContext(ctx, `
SELECT
 (SELECT count(*) FROM academy_courses WHERE center=$1 AND archived_at IS NULL),
 (SELECT count(DISTINCT e.account_id) FROM student_enrollments e
   JOIN academy_courses ac ON ac.center=e.center AND ac.year_id=e.year_id
   WHERE e.center=$1 AND e.deleted_at IS NULL AND ac.archived_at IS NULL),
 (SELECT count(*) FROM calendar_published_sessions ps
   JOIN academy_courses ac ON ac.center=ps.center AND ac.offering_id=ps.offering_id
   WHERE ps.center=$1 AND ps.state='scheduled' AND ac.archived_at IS NULL
     AND ps.session_date BETWEEN current_date AND current_date+6),
 coalesce((SELECT sum(d.amount-d.discount) FROM tuition_documents d
   JOIN student_enrollments e ON e.center=d.center AND e.id=d.enrollment_id
   JOIN academy_courses ac ON ac.center=e.center AND ac.year_id=e.year_id
   WHERE d.center=$1 AND d.action='issue'),0),
 coalesce((SELECT sum(CASE d.action WHEN 'pay' THEN d.amount ELSE -d.amount END) FROM tuition_documents d
   JOIN student_enrollments e ON e.center=d.center AND e.id=d.enrollment_id
   JOIN academy_courses ac ON ac.center=e.center AND ac.year_id=e.year_id
   WHERE d.center=$1 AND d.action IN ('pay','reverse')),0),
 coalesce((SELECT sum(amount) FROM academy_session_credits WHERE center=$1 AND remedy='credit'),0)`, c).
		Scan(&out.ActiveCourses, &out.Trainees, &out.SessionsThisWeek, &out.Outstanding, &out.Collected, &out.Credits)
	if e != nil {
		return out, e
	}
	out.Outstanding -= out.Collected + out.Credits
	if out.Outstanding < 0 {
		out.Outstanding = 0
	}
	return out, nil
}

type TraineeRow struct {
	EnrollmentID      string `json:"enrollmentId"`
	Student           string `json:"student"`
	Name              string `json:"name"`
	CourseID          string `json:"courseId"`
	CourseTitle       string `json:"courseTitle"`
	CourseType        string `json:"courseType"`
	EnrolledOn        string `json:"enrolledOn"`
	RemainingSessions int    `json:"remainingSessions"`
	Gross             int64  `json:"gross"`
	Discount          int64  `json:"discount"`
	Net               int64  `json:"net"`
	Paid              int64  `json:"paid"`
	Credit            int64  `json:"credit"`
	Outstanding       int64  `json:"outstanding"`
	PaymentKind       string `json:"paymentKind"`
	NextDue           string `json:"nextDue"`
	NextDueAmount     int64  `json:"nextDueAmount"`
}

const traineeQuery = `
SELECT e.id::text,a.username,a.display_name,ac.id::text,ac.title,ac.course_type,
 coalesce(t.enrolled_on,e.starts_on)::text,
 coalesce(t.remaining_sessions,ac.session_count),
 d.amount,d.discount,d.amount-d.discount,
 coalesce((SELECT sum(CASE x.action WHEN 'pay' THEN x.amount ELSE -x.amount END)
   FROM tuition_documents x WHERE x.center=e.center AND x.enrollment_id=e.id AND x.action IN ('pay','reverse')),0),
 coalesce((SELECT sum(amount) FROM academy_session_credits cr
   WHERE cr.center=e.center AND cr.enrollment_id=e.id AND cr.remedy='credit'),0),
 coalesce(t.payment_kind,'cash'),
 coalesce((SELECT min(due)::text FROM tuition_balances b
   WHERE b.center=e.center AND b.enrollment_id=e.id AND b.remaining>0),''),
 coalesce((SELECT remaining FROM tuition_balances b
   WHERE b.center=e.center AND b.enrollment_id=e.id AND b.remaining>0 ORDER BY due LIMIT 1),0)
FROM student_enrollments e
JOIN accounts a ON a.id=e.account_id
JOIN academy_courses ac ON ac.center=e.center AND ac.year_id=e.year_id
JOIN tuition_documents d ON d.center=e.center AND d.enrollment_id=e.id AND d.action='issue'
LEFT JOIN academy_enrollment_tuition t ON t.center=e.center AND t.enrollment_id=e.id
WHERE e.center=$1 AND e.deleted_at IS NULL`

func scanTrainees(rows *sql.Rows) ([]TraineeRow, error) {
	out := []TraineeRow{}
	for rows.Next() {
		var v TraineeRow
		if e := rows.Scan(&v.EnrollmentID, &v.Student, &v.Name, &v.CourseID, &v.CourseTitle, &v.CourseType,
			&v.EnrolledOn, &v.RemainingSessions, &v.Gross, &v.Discount, &v.Net, &v.Paid, &v.Credit,
			&v.PaymentKind, &v.NextDue, &v.NextDueAmount); e != nil {
			return out, e
		}
		v.Outstanding = v.Net - v.Paid - v.Credit
		if v.Outstanding < 0 {
			v.Outstanding = 0
		}
		out = append(out, v)
	}
	return out, rows.Err()
}

// Trainees lists every academy enrollment (trainees tab + finance tab share it).
func (s Store) Trainees(ctx context.Context, h []byte, c string) ([]TraineeRow, error) {
	out := []TraineeRow{}
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	if _, e = requireAcademy(ctx, tx, h, c, "enrollment.view"); e != nil {
		return out, e
	}
	if _, e = requireAcademy(ctx, tx, h, c, "finance.view"); e != nil {
		return out, e
	}
	rows, e := tx.QueryContext(ctx, traineeQuery+` ORDER BY ac.title,a.display_name LIMIT 500`, c)
	if e != nil {
		return out, e
	}
	defer rows.Close()
	return scanTrainees(rows)
}

// Quote previews the tuition breakdown before any invoice is issued.
func (s Store) Quote(ctx context.Context, h []byte, c, id string, terms TuitionTerms) (TuitionQuote, error) {
	var q TuitionQuote
	if !uuid.MatchString(id) {
		return q, Invalid
	}
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return q, e
	}
	defer tx.Rollback()
	if _, e = requireAcademy(ctx, tx, h, c, "finance.view"); e != nil {
		return q, e
	}
	return quoteTx(ctx, tx, c, id, terms)
}

func quoteTx(ctx context.Context, tx *sql.Tx, c, id string, terms TuitionTerms) (TuitionQuote, error) {
	var q TuitionQuote
	var courseType, startsOn, endsOn string
	var total int
	var sessionFee int64
	var archived sql.NullTime
	e := tx.QueryRowContext(ctx, `SELECT course_type,starts_on::text,ends_on::text,session_count,session_fee,archived_at
	 FROM academy_courses WHERE center=$1 AND id::text=$2`, c, id).
		Scan(&courseType, &startsOn, &endsOn, &total, &sessionFee, &archived)
	if e != nil {
		return q, mapError(e)
	}
	if archived.Valid {
		return q, RuleError{Message: "این دوره بایگانی شده است و ثبت‌نام تازه ندارد."}
	}
	if terms.EnrolledOn == "" {
		terms.EnrolledOn = startsOn
	}
	if terms.EnrolledOn < startsOn || terms.EnrolledOn > endsOn {
		return q, RuleError{Message: "تاریخ ثبت‌نام باید داخل بازهٔ دوره باشد."}
	}
	var held int
	e = tx.QueryRowContext(ctx, `SELECT count(*) FROM calendar_published_sessions ps
	 JOIN academy_courses ac ON ac.center=ps.center AND ac.offering_id=ps.offering_id
	 WHERE ac.center=$1 AND ac.id::text=$2 AND ps.state='scheduled' AND ps.session_date<$3`, c, id, terms.EnrolledOn).Scan(&held)
	if e != nil {
		return q, e
	}
	return CalculateTuition(courseType, total, held, sessionFee, terms)
}

// ---- Edit / archive course ----

type CourseEdit struct {
	Title               string `json:"title"`
	StartsOn            string `json:"startsOn"`
	EndsOn              string `json:"endsOn"`
	Capacity            int    `json:"capacity"`
	CourseType          string `json:"courseType"`
	SessionCount        int    `json:"sessionCount"`
	SessionFee          int64  `json:"sessionFee"`
	ScheduleWeekdays    []int  `json:"scheduleWeekdays"`
	ScheduleStartMinute int    `json:"scheduleStartMinute"`
	ScheduleEndMinute   int    `json:"scheduleEndMinute"`
}

func (s Store) UpdateCourse(ctx context.Context, h []byte, c, id string, v CourseEdit) (Course, error) {
	out := Course{}
	v.Title = normalized(v.Title)
	if !uuid.MatchString(id) || v.Title == "" || len(v.Title) > 200 || !validDate(v.StartsOn) || !validDate(v.EndsOn) ||
		v.StartsOn >= v.EndsOn || !validCourseType(v.CourseType) || !courseTypeCapacityOK(v.CourseType, v.Capacity) ||
		v.SessionCount < 1 || v.SessionCount > 10000 || v.SessionFee < 10 || v.SessionFee%10 != 0 ||
		!validWeekdays(v.ScheduleWeekdays) ||
		(v.ScheduleStartMinute != 0 || v.ScheduleEndMinute != 0) &&
			(v.ScheduleStartMinute < 0 || v.ScheduleEndMinute > 1440 || v.ScheduleEndMinute-v.ScheduleStartMinute < 30 || v.ScheduleEndMinute-v.ScheduleStartMinute > 240) {
		return out, Invalid
	}
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	if _, e = requireAcademy(ctx, tx, h, c, "education.manage"); e != nil {
		return out, e
	}
	var yearID, offeringID string
	var students, scheduled int
	e = tx.QueryRowContext(ctx, `SELECT ac.year_id::text,ac.offering_id::text,
	 (SELECT count(*) FROM student_enrollments e WHERE e.center=ac.center AND e.year_id=ac.year_id AND e.deleted_at IS NULL),
	 (SELECT count(*) FROM calendar_published_sessions ps WHERE ps.center=ac.center AND ps.offering_id=ac.offering_id AND ps.state='scheduled')
	 FROM academy_courses ac WHERE ac.center=$1 AND ac.id::text=$2 FOR UPDATE OF ac`, c, id).
		Scan(&yearID, &offeringID, &students, &scheduled)
	if e != nil {
		return out, mapError(e)
	}
	if v.Capacity < students {
		return out, RuleError{Message: "ظرفیت نمی‌تواند از تعداد کارآموزان ثبت‌شده کمتر باشد."}
	}
	if v.SessionCount < scheduled {
		return out, RuleError{Message: "تعداد جلسات نمی‌تواند از جلسات ثبت‌شده کمتر باشد."}
	}
	days := v.ScheduleWeekdays
	if days == nil {
		days = []int{}
	}
	sort.Ints(days)
	var startMinute, endMinute any
	if v.ScheduleEndMinute != 0 {
		startMinute, endMinute = v.ScheduleStartMinute, v.ScheduleEndMinute
	}
	if _, e = tx.ExecContext(ctx, `UPDATE academy_courses SET title=$3,starts_on=$4,ends_on=$5,capacity=$6,
	 course_type=$7,session_count=$8::int,session_fee=$9::bigint,fee=$8::bigint*$9::bigint,schedule_weekdays=$10,
	 schedule_start_minute=$11,schedule_end_minute=$12 WHERE center=$1 AND id::text=$2`,
		c, id, v.Title, v.StartsOn, v.EndsOn, v.Capacity, v.CourseType, v.SessionCount, v.SessionFee,
		pq.Array(days), startMinute, endMinute); e != nil {
		return out, mapError(e)
	}
	if _, e = tx.ExecContext(ctx, `UPDATE education_offerings SET title=$3,capacity=$4 WHERE center=$1 AND id::text=$2`,
		c, offeringID, v.Title, v.Capacity); e != nil {
		return out, mapError(e)
	}
	if _, e = tx.ExecContext(ctx, `UPDATE education_classes SET capacity=$3 WHERE center=$1 AND year_id::text=$2`,
		c, yearID, v.Capacity); e != nil {
		return out, mapError(e)
	}
	out, e = scanCourse(tx.QueryRowContext(ctx, courseQuery()+` WHERE ac.center=$1 AND ac.id::text=$2`, c, id))
	if e != nil {
		return out, e
	}
	return out, mapError(tx.Commit())
}

func (s Store) ArchiveCourse(ctx context.Context, h []byte, c, id string, archived bool) (Course, error) {
	out := Course{}
	if !uuid.MatchString(id) {
		return out, Invalid
	}
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	if _, e = requireAcademy(ctx, tx, h, c, "education.manage"); e != nil {
		return out, e
	}
	res, e := tx.ExecContext(ctx, `UPDATE academy_courses SET archived_at=CASE WHEN $3 THEN now() ELSE NULL END
	 WHERE center=$1 AND id::text=$2`, c, id, archived)
	if e != nil {
		return out, mapError(e)
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return out, Missing
	}
	out, e = scanCourse(tx.QueryRowContext(ctx, courseQuery()+` WHERE ac.center=$1 AND ac.id::text=$2`, c, id))
	if e != nil {
		return out, e
	}
	return out, mapError(tx.Commit())
}

// ---- Cancel a session by the academy: makeup session or credit ----

type CancelInput struct {
	RequestID         string `json:"requestId"`
	Reason            string `json:"reason"`
	Remedy            string `json:"remedy"` // makeup|credit
	MakeupDate        string `json:"makeupDate"`
	MakeupStartMinute int    `json:"makeupStartMinute"`
	MakeupEndMinute   int    `json:"makeupEndMinute"`
}

type CancelResult struct {
	SessionID       string `json:"sessionId"`
	Remedy          string `json:"remedy"`
	MakeupSessionID string `json:"makeupSessionId,omitempty"`
	Trainees        int    `json:"trainees"`
	CreditTotal     int64  `json:"creditTotal"`
}

func (s Store) CancelSession(ctx context.Context, h []byte, c, courseID, sessionID string, v CancelInput) (CancelResult, error) {
	out := CancelResult{SessionID: sessionID, Remedy: v.Remedy}
	v.Reason = strings.TrimSpace(v.Reason)
	if !uuid.MatchString(courseID) || !uuid.MatchString(sessionID) || !uuid.MatchString(v.RequestID) ||
		v.Reason == "" || len(v.Reason) > 1000 || (v.Remedy != "makeup" && v.Remedy != "credit") ||
		(v.Remedy == "makeup" && (!validDate(v.MakeupDate) || v.MakeupStartMinute < 0 || v.MakeupEndMinute > 1440 ||
			v.MakeupEndMinute-v.MakeupStartMinute < 30 || v.MakeupEndMinute-v.MakeupStartMinute > 240)) {
		return out, Invalid
	}
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	a, e := requireAcademy(ctx, tx, h, c, "education.manage")
	if e != nil {
		return out, e
	}
	if _, e = requireAcademy(ctx, tx, h, c, "calendar.publications.publish"); e != nil {
		return out, e
	}
	if _, e = tx.ExecContext(ctx, `SELECT pg_advisory_xact_lock(hashtext($1))`, c+":academy:cancel:"+v.RequestID); e != nil {
		return out, e
	}
	hash := fingerprint(struct {
		Course, Session string
		Input           CancelInput
	}{courseID, sessionID, v})
	var prior []byte
	e = tx.QueryRowContext(ctx, `SELECT fingerprint FROM academy_cancel_requests WHERE center=$1 AND actor_id=$2 AND request_id=$3`,
		c, a.ID, v.RequestID).Scan(&prior)
	if e == nil {
		if string(prior) != string(hash) {
			return out, Conflict
		}
		// Replay: report the recorded remedy without touching anything again.
		e = tx.QueryRowContext(ctx, `SELECT remedy,coalesce(makeup_session_id::text,''),count(*),coalesce(sum(amount),0)
		 FROM academy_session_credits WHERE center=$1 AND session_id::text=$2 GROUP BY remedy,makeup_session_id`, c, sessionID).
			Scan(&out.Remedy, &out.MakeupSessionID, &out.Trainees, &out.CreditTotal)
		if e != nil && e != sql.ErrNoRows {
			return out, e
		}
		return out, nil
	}
	if e != sql.ErrNoRows {
		return out, e
	}
	var state string
	var sessionFee int64
	e = tx.QueryRowContext(ctx, `SELECT ps.state,ac.session_fee FROM calendar_published_sessions ps
	 JOIN academy_courses ac ON ac.center=ps.center AND ac.offering_id=ps.offering_id
	 WHERE ps.center=$1 AND ps.id::text=$2 AND ac.id::text=$3 FOR UPDATE OF ps`, c, sessionID, courseID).
		Scan(&state, &sessionFee)
	if e != nil {
		return out, mapError(e)
	}
	if state != "scheduled" {
		return out, RuleError{Message: "این جلسه قبلاً لغو شده است."}
	}
	// Roster with each trainee's net per-session value (absence is irrelevant
	// here: the academy cancelled, so everyone enrolled is made whole).
	rows, e := tx.QueryContext(ctx, `SELECT e.id::text,coalesce(t.net,0),coalesce(t.remaining_sessions,0)
	 FROM calendar_published_students p
	 JOIN student_enrollments e ON e.center=p.center AND e.account_id=p.account_id AND e.deleted_at IS NULL
	 JOIN academy_courses ac ON ac.center=e.center AND ac.year_id=e.year_id AND ac.id::text=$3
	 LEFT JOIN academy_enrollment_tuition t ON t.center=e.center AND t.enrollment_id=e.id
	 WHERE p.center=$1 AND p.session_id::text=$2`, c, sessionID, courseID)
	if e != nil {
		return out, e
	}
	type rosterEntry struct {
		enrollment string
		credit     int64
	}
	roster := []rosterEntry{}
	for rows.Next() {
		var entry rosterEntry
		var net int64
		var remaining int
		if e = rows.Scan(&entry.enrollment, &net, &remaining); e != nil {
			rows.Close()
			return out, e
		}
		entry.credit = PerSessionCredit(net, remaining, sessionFee)
		roster = append(roster, entry)
	}
	e = rows.Err()
	rows.Close()
	if e != nil {
		return out, e
	}
	// Cancel first so the makeup session fits the planned session count;
	// everything is one transaction, so a failed makeup restores the session.
	res, e := tx.ExecContext(ctx, `UPDATE calendar_published_sessions SET state='cancelled'
	 WHERE center=$1 AND id::text=$2 AND state='scheduled' AND starts_at>clock_timestamp()`, c, sessionID)
	if e != nil {
		return out, mapError(e)
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return out, RuleError{Message: "فقط جلسهٔ آینده را می‌توان لغو کرد."}
	}
	if _, e = tx.ExecContext(ctx, `UPDATE calendar_reservations SET released_at=now()
	 WHERE center=$1 AND session_id::text=$2 AND released_at IS NULL`, c, sessionID); e != nil {
		return out, e
	}
	makeupID := ""
	if v.Remedy == "makeup" {
		makeup, err := s.createSessionTx(ctx, tx, h, c, courseID, SessionInput{
			RequestID: deterministicUUID(v.RequestID + ":makeup"), Date: v.MakeupDate,
			StartMinute: v.MakeupStartMinute, EndMinute: v.MakeupEndMinute})
		if err != nil {
			return out, err
		}
		makeupID = makeup.ID
		out.MakeupSessionID = makeupID
	}
	action := "cancel"
	if v.Remedy == "makeup" {
		action = "makeup"
	}
	if _, e = tx.ExecContext(ctx, `INSERT INTO calendar_session_changes(center,source_id,replacement_id,action,reason,actor_id)
	 VALUES($1,$2,NULLIF($3,'')::uuid,$4,$5,$6)`, c, sessionID, makeupID, action, v.Reason, a.ID); e != nil {
		return out, mapError(e)
	}
	for _, entry := range roster {
		amount := int64(0)
		if v.Remedy == "credit" {
			amount = entry.credit
			out.CreditTotal += amount
		}
		if _, e = tx.ExecContext(ctx, `INSERT INTO academy_session_credits
		 (center,course_id,session_id,enrollment_id,remedy,amount,makeup_session_id,reason,actor_id)
		 VALUES($1,$2,$3,$4,$5,$6,NULLIF($7,'')::uuid,$8,$9)`,
			c, courseID, sessionID, entry.enrollment, v.Remedy, amount, makeupID, v.Reason, a.ID); e != nil {
			return out, mapError(e)
		}
	}
	out.Trainees = len(roster)
	if _, e = tx.ExecContext(ctx, `INSERT INTO academy_cancel_requests(center,actor_id,request_id,session_id,fingerprint)
	 VALUES($1,$2,$3,$4,$5)`, c, a.ID, v.RequestID, sessionID, hash); e != nil {
		return out, mapError(e)
	}
	return out, mapError(tx.Commit())
}

func deterministicUUID(seed string) string {
	sum := fingerprint(seed)
	hex := "0123456789abcdef"
	b := make([]byte, 36)
	pos := 0
	for i := 0; i < 16; i++ {
		if i == 4 || i == 6 || i == 8 || i == 10 {
			b[pos] = '-'
			pos++
		}
		v := sum[i]
		if i == 6 {
			v = v&0x0f | 0x40
		}
		if i == 8 {
			v = v&0x3f | 0x80
		}
		b[pos] = hex[v>>4]
		b[pos+1] = hex[v&0x0f]
		pos += 2
	}
	return string(b)
}
