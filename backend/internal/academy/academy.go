package academy

import (
	"arezo/internal/access"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"errors"
	"regexp"
	"sort"
	"strings"
	"time"

	"github.com/lib/pq"
)

var (
	Invalid  = errors.New("مشخصات دوره یا ثبت‌نام معتبر نیست.")
	Missing  = errors.New("دوره یا کارآموز در ماهور پیدا نشد.")
	Conflict = errors.New("دوره، ظرفیت یا ثبت‌نام تغییر کرده است؛ فهرست را بازخوانی کنید.")
	uuid     = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)
)

type RuleError struct{ Message string }

func (e RuleError) Error() string { return e.Message }

type Store struct{ DB *sql.DB }
type Person struct {
	Username string `json:"username"`
	Name     string `json:"name"`
}

func (s Store) People(ctx context.Context, h []byte, c, role, search string) ([]Person, error) {
	out := []Person{}
	if role != "teacher" && role != "student" {
		return out, Invalid
	}
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	permission := "enrollment.manage"
	if role == "teacher" {
		permission = "education.manage"
	}
	if _, e = requireAcademy(ctx, tx, h, c, permission); e != nil {
		return out, e
	}
	rows, e := tx.QueryContext(ctx, `SELECT a.username,a.display_name FROM memberships m JOIN accounts a ON a.id=m.account_id WHERE m.center=$1 AND m.role=$2 AND m.active AND m.deleted_at IS NULL AND ($3='' OR a.username ILIKE '%'||$3||'%' OR a.display_name ILIKE '%'||$3||'%') ORDER BY a.display_name,a.username LIMIT 100`, c, role, normalized(search))
	if e != nil {
		return out, e
	}
	defer rows.Close()
	for rows.Next() {
		var p Person
		if e = rows.Scan(&p.Username, &p.Name); e != nil {
			return out, e
		}
		out = append(out, p)
	}
	return out, rows.Err()
}

type CourseInput struct {
	RequestID           string `json:"requestId"`
	Code                string `json:"code"`
	Title               string `json:"title"`
	Teacher             string `json:"teacher"`
	StartsOn            string `json:"startsOn"`
	EndsOn              string `json:"endsOn"`
	Capacity            int    `json:"capacity"`
	SessionMinutes      int    `json:"sessionMinutes"`
	TotalMinutes        int    `json:"totalMinutes"`
	Fee                 int64  `json:"fee"`
	SessionCount        int    `json:"sessionCount"`
	SessionFee          int64  `json:"sessionFee"`
	CourseType          string `json:"courseType"`
	ScheduleWeekdays    []int  `json:"scheduleWeekdays"`
	ScheduleStartMinute int    `json:"scheduleStartMinute"`
	ScheduleEndMinute   int    `json:"scheduleEndMinute"`
}
type Course struct {
	ID                  string `json:"id"`
	OfferingID          string `json:"offeringId"`
	Code                string `json:"code"`
	Title               string `json:"title"`
	Teacher             string `json:"teacher"`
	StartsOn            string `json:"startsOn"`
	EndsOn              string `json:"endsOn"`
	Capacity            int    `json:"capacity"`
	Students            int    `json:"students"`
	Fee                 int64  `json:"fee"`
	SessionCount        int    `json:"sessionCount"`
	SessionFee          int64  `json:"sessionFee"`
	CourseType          string `json:"courseType"`
	Archived            bool   `json:"archived"`
	HeldSessions        int    `json:"heldSessions"`
	ScheduledSessions   int    `json:"scheduledSessions"`
	NextSessionDate     string `json:"nextSessionDate"`
	ScheduleWeekdays    []int  `json:"scheduleWeekdays"`
	ScheduleStartMinute int    `json:"scheduleStartMinute"`
	ScheduleEndMinute   int    `json:"scheduleEndMinute"`
}
type EnrollmentInput struct {
	RequestID string `json:"requestId"`
	Student   string `json:"student"`
	Discount  int64  `json:"discount"` // legacy fixed discount in rials
	TuitionTerms
}
type Enrollment struct {
	ID                string            `json:"id"`
	Student           string            `json:"student"`
	Name              string            `json:"name"`
	Fee               int64             `json:"fee"` // gross for remaining sessions
	Discount          int64             `json:"discount"`
	Paid              int64             `json:"paid"`
	EnrolledOn        string            `json:"enrolledOn"`
	RemainingSessions int               `json:"remainingSessions"`
	SessionFee        int64             `json:"sessionFee"`
	Net               int64             `json:"net"`
	Credit            int64             `json:"credit"`
	PaymentKind       string            `json:"paymentKind"`
	Installments      []InstallmentPlan `json:"installments,omitempty"`
}

func validDate(v string) bool    { _, e := time.Parse(time.DateOnly, v); return e == nil }
func normalized(v string) string { return strings.TrimSpace(v) }
func (v CourseInput) valid() bool {
	return uuid.MatchString(v.RequestID) && len(normalized(v.Code)) > 0 && len(normalized(v.Code)) <= 40 &&
		len(normalized(v.Title)) > 0 && len(normalized(v.Title)) <= 200 && len(normalized(v.Teacher)) > 0 &&
		validDate(v.StartsOn) && validDate(v.EndsOn) && v.StartsOn < v.EndsOn &&
		v.Capacity >= 1 && v.Capacity <= 10000 && v.SessionMinutes >= 30 && v.SessionMinutes <= 240 &&
		v.TotalMinutes >= v.SessionMinutes && v.TotalMinutes <= 100000 &&
		v.SessionCount >= 1 && v.SessionCount <= 10000 && v.SessionFee >= 10 && v.SessionFee%10 == 0 &&
		v.SessionFee <= 9000000000000000/int64(v.SessionCount) && v.Fee == int64(v.SessionCount)*v.SessionFee &&
		(v.CourseType == "" || validCourseType(v.CourseType)) &&
		(v.CourseType == "" || courseTypeCapacityOK(v.CourseType, v.Capacity)) &&
		validWeekdays(v.ScheduleWeekdays) &&
		((v.ScheduleStartMinute == 0 && v.ScheduleEndMinute == 0) ||
			(v.ScheduleStartMinute >= 0 && v.ScheduleEndMinute <= 1440 && v.ScheduleEndMinute-v.ScheduleStartMinute >= 30 && v.ScheduleEndMinute-v.ScheduleStartMinute <= 240))
}
func mapError(e error) error {
	if errors.Is(e, sql.ErrNoRows) {
		return Missing
	}
	var pe *pq.Error
	if errors.As(e, &pe) {
		switch string(pe.Code) {
		case "23505", "23P01", "40001", "40P01":
			return Conflict
		case "23514", "23503", "22P02":
			return Invalid
		}
	}
	return e
}
func fingerprint(v any) []byte { raw, _ := json.Marshal(v); sum := sha256.Sum256(raw); return sum[:] }
func requireAcademy(ctx context.Context, tx *sql.Tx, h []byte, c, permission string) (access.Actor, error) {
	if c != "academy" {
		return access.Actor{}, access.Denied
	}
	return access.Require(ctx, tx, h, c, permission)
}
func courseQuery() string {
	return `SELECT ac.id::text,ac.offering_id::text,ac.code,ac.title,a.display_name,ac.starts_on::text,ac.ends_on::text,ac.capacity,ac.fee,
 (SELECT count(*) FROM student_enrollments e WHERE e.center=ac.center AND e.year_id=ac.year_id AND e.deleted_at IS NULL)::int,ac.session_count,ac.session_fee,
 ac.course_type,ac.archived_at IS NOT NULL,
 (SELECT count(*) FROM calendar_published_sessions ps WHERE ps.center=ac.center AND ps.offering_id=ac.offering_id AND ps.state='scheduled' AND ps.session_date<current_date)::int,
 (SELECT count(*) FROM calendar_published_sessions ps WHERE ps.center=ac.center AND ps.offering_id=ac.offering_id AND ps.state='scheduled')::int,
 coalesce((SELECT min(ps.session_date)::text FROM calendar_published_sessions ps WHERE ps.center=ac.center AND ps.offering_id=ac.offering_id AND ps.state='scheduled' AND ps.session_date>=current_date),''),
 ac.schedule_weekdays,coalesce(ac.schedule_start_minute,0),coalesce(ac.schedule_end_minute,0)
 FROM academy_courses ac JOIN education_offering_instructors oi ON oi.center=ac.center AND oi.offering_id=ac.offering_id
 JOIN education_instructors i ON i.center=oi.center AND i.id=oi.instructor_id JOIN accounts a ON a.id=i.account_id`
}
func scanCourse(row *sql.Row) (Course, error) {
	var v Course
	var weekdays pq.Int64Array
	e := row.Scan(&v.ID, &v.OfferingID, &v.Code, &v.Title, &v.Teacher, &v.StartsOn, &v.EndsOn, &v.Capacity, &v.Fee, &v.Students, &v.SessionCount, &v.SessionFee, &v.CourseType, &v.Archived, &v.HeldSessions, &v.ScheduledSessions, &v.NextSessionDate, &weekdays, &v.ScheduleStartMinute, &v.ScheduleEndMinute)
	v.ScheduleWeekdays = []int{}
	for _, day := range weekdays {
		v.ScheduleWeekdays = append(v.ScheduleWeekdays, int(day))
	}
	return v, mapError(e)
}
func (s Store) Courses(ctx context.Context, h []byte, c string) ([]Course, error) {
	out := []Course{}
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	if _, e = requireAcademy(ctx, tx, h, c, "education.view"); e != nil {
		return out, e
	}
	rows, e := tx.QueryContext(ctx, courseQuery()+` WHERE ac.center=$1 ORDER BY ac.starts_on DESC,ac.code LIMIT 200`, c)
	if e != nil {
		return out, e
	}
	defer rows.Close()
	for rows.Next() {
		var v Course
		var weekdays pq.Int64Array
		if e = rows.Scan(&v.ID, &v.OfferingID, &v.Code, &v.Title, &v.Teacher, &v.StartsOn, &v.EndsOn, &v.Capacity, &v.Fee, &v.Students, &v.SessionCount, &v.SessionFee, &v.CourseType, &v.Archived, &v.HeldSessions, &v.ScheduledSessions, &v.NextSessionDate, &weekdays, &v.ScheduleStartMinute, &v.ScheduleEndMinute); e != nil {
			return out, e
		}
		v.ScheduleWeekdays = []int{}
		for _, day := range weekdays {
			v.ScheduleWeekdays = append(v.ScheduleWeekdays, int(day))
		}
		out = append(out, v)
	}
	return out, rows.Err()
}
func (s Store) Create(ctx context.Context, h []byte, c string, v CourseInput) (Course, error) {
	out := Course{}
	v.Code = normalized(v.Code)
	v.Title = normalized(v.Title)
	v.Teacher = normalized(v.Teacher)
	if v.SessionCount == 0 && v.SessionFee == 0 && v.Fee > 0 {
		v.SessionCount, v.SessionFee = 1, v.Fee
	}
	if v.CourseType == "" {
		v.CourseType = "group"
	}
	if v.ScheduleWeekdays == nil {
		v.ScheduleWeekdays = []int{}
	}
	if !v.valid() {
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
	if _, e = tx.ExecContext(ctx, `SELECT pg_advisory_xact_lock(hashtext($1))`, c+":academy:course:"+v.RequestID); e != nil {
		return out, e
	}
	hash := fingerprint(v)
	var prior []byte
	var id string
	e = tx.QueryRowContext(ctx, `SELECT course_id::text,fingerprint FROM academy_course_requests WHERE center=$1 AND actor_id=$2 AND request_id=$3`, c, a.ID, v.RequestID).Scan(&id, &prior)
	if e == nil {
		if string(prior) != string(hash) {
			return out, Conflict
		}
		return scanCourse(tx.QueryRowContext(ctx, courseQuery()+` WHERE ac.center=$1 AND ac.id::text=$2`, c, id))
	}
	if e != sql.ErrNoRows {
		return out, e
	}
	var teacher int64
	e = tx.QueryRowContext(ctx, `SELECT a.id FROM accounts a JOIN memberships m ON m.account_id=a.id WHERE a.username=$1 AND m.center=$2 AND m.role='teacher' AND m.active AND m.deleted_at IS NULL`, v.Teacher, c).Scan(&teacher)
	if e != nil {
		return out, mapError(e)
	}
	var year, track, grade, subject, period, kind, space, group, off, instructor, pattern, plan string
	e = tx.QueryRowContext(ctx, `INSERT INTO education_years(center,title,starts_on,ends_on,unit_minutes) VALUES($1,$2,$3,$4,60) RETURNING id::text`, c, v.Title+" · "+v.Code, v.StartsOn, v.EndsOn).Scan(&year)
	if e != nil {
		return out, mapError(e)
	}
	for _, item := range []struct {
		kind, code, title string
		dest              *string
	}{
		{"track", "academy-" + v.Code + "-track", "دوره‌های ماهور", &track},
		{"grade", "academy-" + v.Code + "-trainee", "کارآموز", &grade},
	} {
		if e = tx.QueryRowContext(ctx, `INSERT INTO education_catalog(center,kind,code,title) VALUES($1,$2,$3,$4) RETURNING id::text`, c, item.kind, item.code, item.title).Scan(item.dest); e != nil {
			return out, mapError(e)
		}
	}
	e = tx.QueryRowContext(ctx, `INSERT INTO education_catalog(center,kind,code,title,track_id) VALUES($1,'course',$2,$3,$4) RETURNING id::text`, c, "academy-"+v.Code+"-course", v.Title, track).Scan(&subject)
	if e != nil {
		return out, mapError(e)
	}
	e = tx.QueryRowContext(ctx, `INSERT INTO education_periods(center,year_id,title,starts_on,ends_on) VALUES($1,$2,$3,$4,$5) RETURNING id::text`, c, year, "زمان دوره", v.StartsOn, v.EndsOn).Scan(&period)
	if e != nil {
		return out, mapError(e)
	}
	e = tx.QueryRowContext(ctx, `INSERT INTO education_resource_definitions(center,kind,code,title) VALUES($1,'space-type',$2,'فضای برگزاری دوره') RETURNING id::text`, c, "academy-"+v.Code+"-space").Scan(&kind)
	if e != nil {
		return out, mapError(e)
	}
	e = tx.QueryRowContext(ctx, `INSERT INTO education_spaces(center,code,title,kind_id,capacity) VALUES($1,$2,$3,$4,$5) RETURNING id::text`, c, "academy-"+v.Code+"-room", "فضای دورهٔ "+v.Title, kind, v.Capacity).Scan(&space)
	if e != nil {
		return out, mapError(e)
	}
	e = tx.QueryRowContext(ctx, `INSERT INTO education_classes(center,year_id,track_id,grade_id,code,title,capacity) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id::text`, c, year, track, grade, v.Code, "گروه "+v.Title, v.Capacity).Scan(&group)
	if e != nil {
		return out, mapError(e)
	}
	e = tx.QueryRowContext(ctx, `INSERT INTO education_offerings(center,year_id,period_id,class_id,course_id,title,capacity,theory_minutes,practical_minutes,session_minutes,space_kind_id,preferred_space_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,0,$9,$10,$11) RETURNING id::text`, c, year, period, group, subject, v.Title, v.Capacity, v.TotalMinutes, pq.Array([]int{v.SessionMinutes}), kind, space).Scan(&off)
	if e != nil {
		return out, mapError(e)
	}
	availability := `[{"day":0,"start":0,"end":1440},{"day":1,"start":0,"end":1440},{"day":2,"start":0,"end":1440},{"day":3,"start":0,"end":1440},{"day":4,"start":0,"end":1440},{"day":5,"start":0,"end":1440},{"day":6,"start":0,"end":1440}]`
	e = tx.QueryRowContext(ctx, `INSERT INTO education_instructors(center,year_id,account_id,daily_minutes,weekly_minutes,availability) VALUES($1,$2,$3,1440,10080,$4::jsonb) RETURNING id::text`, c, year, teacher, availability).Scan(&instructor)
	if e != nil {
		return out, mapError(e)
	}
	for _, q := range []string{`INSERT INTO education_instructor_courses(center,instructor_id,course_id) VALUES($1,$2,$3)`, `INSERT INTO education_offering_instructors(center,offering_id,year_id,instructor_id) VALUES($1,$2,$3,$4)`} {
		if strings.Contains(q, "offering_instructors") {
			_, e = tx.ExecContext(ctx, q, c, off, year, instructor)
		} else {
			_, e = tx.ExecContext(ctx, q, c, instructor, subject)
		}
		if e != nil {
			return out, mapError(e)
		}
	}
	e = tx.QueryRowContext(ctx, `INSERT INTO calendar_bell_patterns(center,year_id,period_id,title,starts_on,ends_on,shifts,slots) VALUES($1,$2,$3,$4,$5,$6,'[{"title":"جلسات دوره"}]'::jsonb,'[{"title":"جلسه"}]'::jsonb) RETURNING id::text`, c, year, period, "جلسات "+v.Title, v.StartsOn, v.EndsOn).Scan(&pattern)
	if e != nil {
		return out, mapError(e)
	}
	e = tx.QueryRowContext(ctx, `INSERT INTO calendar_weekly_plans(center,year_id,pattern_id,period_id,title,pattern_snapshot) VALUES($1,$2,$3,$4,$5,'{}'::jsonb) RETURNING id::text`, c, year, pattern, period, "جلسات "+v.Title).Scan(&plan)
	if e != nil {
		return out, mapError(e)
	}
	var scheduleStart, scheduleEnd any
	if v.ScheduleEndMinute != 0 {
		scheduleStart, scheduleEnd = v.ScheduleStartMinute, v.ScheduleEndMinute
	}
	e = tx.QueryRowContext(ctx, `INSERT INTO academy_courses(center,code,title,year_id,offering_id,session_plan_id,fee,starts_on,ends_on,capacity,session_count,session_fee,course_type,schedule_weekdays,schedule_start_minute,schedule_end_minute) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING id::text`, c, v.Code, v.Title, year, off, plan, v.Fee, v.StartsOn, v.EndsOn, v.Capacity, v.SessionCount, v.SessionFee, v.CourseType, pq.Array(v.ScheduleWeekdays), scheduleStart, scheduleEnd).Scan(&id)
	if e != nil {
		return out, mapError(e)
	}
	if _, e = tx.ExecContext(ctx, `INSERT INTO academy_course_requests(center,actor_id,request_id,course_id,fingerprint) VALUES($1,$2,$3,$4,$5)`, c, a.ID, v.RequestID, id, hash); e != nil {
		return out, mapError(e)
	}
	out, e = scanCourse(tx.QueryRowContext(ctx, courseQuery()+` WHERE ac.center=$1 AND ac.id::text=$2`, c, id))
	if e != nil {
		return out, e
	}
	return out, mapError(tx.Commit())
}
func (s Store) Enroll(ctx context.Context, h []byte, c, id string, v EnrollmentInput) (Enrollment, error) {
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return Enrollment{}, e
	}
	defer tx.Rollback()
	out, e := s.enrollTx(ctx, tx, h, c, id, v)
	if e != nil {
		return out, e
	}
	return out, mapError(tx.Commit())
}

type BulkEnrollmentInput struct {
	RequestID string   `json:"requestId"`
	Students  []string `json:"students"`
	Discount  int64    `json:"discount"`
	TuitionTerms
}

func (s Store) EnrollMany(ctx context.Context, h []byte, c, id string, v BulkEnrollmentInput) ([]Enrollment, error) {
	out := []Enrollment{}
	if !uuid.MatchString(v.RequestID) || len(v.Students) == 0 || len(v.Students) > 100 {
		return out, Invalid
	}
	seen := map[string]bool{}
	for i, user := range v.Students {
		user = normalized(user)
		if user == "" || seen[user] {
			return out, Invalid
		}
		seen[user] = true
		v.Students[i] = user
	}
	sort.Strings(v.Students)
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	a, e := requireAcademy(ctx, tx, h, c, "enrollment.manage")
	if e != nil {
		return out, e
	}
	if _, e = requireAcademy(ctx, tx, h, c, "tuition.manage"); e != nil {
		return out, e
	}
	if _, e = tx.ExecContext(ctx, `SELECT pg_advisory_xact_lock(hashtext($1))`, c+":academy:bulk:"+v.RequestID); e != nil {
		return out, e
	}
	hash := fingerprint(struct {
		Course string
		Input  BulkEnrollmentInput
	}{id, v})
	var previous []byte
	e = tx.QueryRowContext(ctx, `SELECT fingerprint FROM academy_bulk_enrollment_requests WHERE center=$1 AND actor_id=$2 AND request_id=$3`, c, a.ID, v.RequestID).Scan(&previous)
	if e == nil && string(previous) != string(hash) {
		return out, Conflict
	}
	if e != nil && e != sql.ErrNoRows {
		return out, e
	}
	newBatch := e == sql.ErrNoRows
	for _, user := range v.Students {
		// Stable per-student request identifiers make a retried batch idempotent.
		var requestID string
		e = tx.QueryRowContext(ctx, `SELECT (substr(encode(digest($1,'sha256'),'hex'),1,8)||'-'||substr(encode(digest($1,'sha256'),'hex'),9,4)||'-4'||substr(encode(digest($1,'sha256'),'hex'),14,3)||'-8'||substr(encode(digest($1,'sha256'),'hex'),18,3)||'-'||substr(encode(digest($1,'sha256'),'hex'),21,12))`, v.RequestID+":"+user).Scan(&requestID)
		if e != nil {
			return out, e
		}
		item, err := s.enrollTx(ctx, tx, h, c, id, EnrollmentInput{RequestID: requestID, Student: user, Discount: v.Discount, TuitionTerms: v.TuitionTerms})
		if err != nil {
			return nil, err
		}
		out = append(out, item)
	}
	if newBatch {
		if _, e = tx.ExecContext(ctx, `INSERT INTO academy_bulk_enrollment_requests(center,actor_id,request_id,course_id,fingerprint) VALUES($1,$2,$3,$4,$5)`, c, a.ID, v.RequestID, id, hash); e != nil {
			return nil, mapError(e)
		}
	}
	return out, mapError(tx.Commit())
}
func (s Store) enrollTx(ctx context.Context, tx *sql.Tx, h []byte, c, id string, v EnrollmentInput) (Enrollment, error) {
	out := Enrollment{}
	v.Student = normalized(v.Student)
	if !uuid.MatchString(id) || !uuid.MatchString(v.RequestID) || v.Student == "" || v.Discount < 0 || v.Discount%10 != 0 {
		return out, Invalid
	}
	a, e := requireAcademy(ctx, tx, h, c, "enrollment.manage")
	if e != nil {
		return out, e
	}
	if _, e = requireAcademy(ctx, tx, h, c, "tuition.manage"); e != nil {
		return out, e
	}
	var year, off, start, end string
	var capacity int
	e = tx.QueryRowContext(ctx, `SELECT year_id::text,offering_id::text,starts_on::text,ends_on::text,capacity FROM academy_courses WHERE center=$1 AND id::text=$2 FOR UPDATE`, c, id).Scan(&year, &off, &start, &end, &capacity)
	if e != nil {
		return out, mapError(e)
	}
	// Legacy fixed discount maps onto the amount-discount terms.
	terms := v.TuitionTerms
	if terms.DiscountKind == "" && v.Discount > 0 {
		terms.DiscountKind, terms.DiscountValue = "amount", v.Discount
	}
	quote, e := quoteTx(ctx, tx, c, id, terms)
	if e != nil {
		return out, e
	}
	hash := fingerprint(struct {
		Course string
		Input  EnrollmentInput
	}{id, v})
	var previous []byte
	e = tx.QueryRowContext(ctx, `SELECT enrollment_id::text,fingerprint FROM academy_enrollment_requests WHERE center=$1 AND actor_id=$2 AND request_id=$3`, c, a.ID, v.RequestID).Scan(&out.ID, &previous)
	if e == nil {
		if string(previous) != string(hash) {
			return Enrollment{}, Conflict
		}
		return s.enrollment(ctx, tx, c, out.ID)
	}
	if e != sql.ErrNoRows {
		return out, e
	}
	var account int64
	var name string
	e = tx.QueryRowContext(ctx, `SELECT a.id,a.display_name FROM accounts a JOIN memberships m ON m.account_id=a.id WHERE a.username=$1 AND m.center=$2 AND m.role='student' AND m.active AND m.deleted_at IS NULL`, v.Student, c).Scan(&account, &name)
	if e != nil {
		return out, mapError(e)
	}
	var count int
	e = tx.QueryRowContext(ctx, `SELECT count(*) FROM student_enrollments WHERE center=$1 AND year_id=$2 AND deleted_at IS NULL`, c, year).Scan(&count)
	if e != nil {
		return out, e
	}
	if count >= capacity {
		return out, Conflict
	}
	var track, grade, group string
	e = tx.QueryRowContext(ctx, `SELECT track_id::text,grade_id::text,id::text FROM education_classes WHERE center=$1 AND year_id=$2`, c, year).Scan(&track, &grade, &group)
	if e != nil {
		return out, mapError(e)
	}
	e = tx.QueryRowContext(ctx, `INSERT INTO student_enrollments(center,year_id,account_id,track_id,grade_id,starts_on,ends_on) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id::text`, c, year, account, track, grade, quote.EnrolledOn, end).Scan(&out.ID)
	if e != nil {
		return out, mapError(e)
	}
	var membership string
	e = tx.QueryRowContext(ctx, `INSERT INTO student_class_memberships(center,year_id,enrollment_id,class_id,starts_on,ends_on) VALUES($1,$2,$3,$4,$5,$6) RETURNING id::text`, c, year, out.ID, group, quote.EnrolledOn, end).Scan(&membership)
	if e != nil {
		return out, mapError(e)
	}
	if _, e = tx.ExecContext(ctx, `INSERT INTO student_unit_selections(center,year_id,enrollment_id,membership_id,offering_id,starts_on,ends_on) VALUES($1,$2,$3,$4,$5,$6,$7)`, c, year, out.ID, membership, off, quote.EnrolledOn, end); e != nil {
		return out, mapError(e)
	}
	// A mid-course joiner joins the roster (and reservations) of sessions
	// already generated for dates from enrollment onward.
	if _, e = tx.ExecContext(ctx, `INSERT INTO calendar_published_students(center,session_id,account_id)
	 SELECT ps.center,ps.id,$3 FROM calendar_published_sessions ps
	 WHERE ps.center=$1 AND ps.offering_id::text=$2 AND ps.state='scheduled'
	   AND ps.session_date>=$4 AND ps.starts_at>clock_timestamp()
	 ON CONFLICT DO NOTHING`, c, off, account, quote.EnrolledOn); e != nil {
		return out, mapError(e)
	}
	if _, e = tx.ExecContext(ctx, `INSERT INTO calendar_reservations(center,session_id,kind,resource_key,starts_at,ends_at)
	 SELECT ps.center,ps.id,'student',$3::text,ps.starts_at,ps.ends_at FROM calendar_published_sessions ps
	 WHERE ps.center=$1 AND ps.offering_id::text=$2 AND ps.state='scheduled'
	   AND ps.session_date>=$4 AND ps.starts_at>clock_timestamp()`, c, off, account, quote.EnrolledOn); e != nil {
		return out, mapError(e)
	}
	// Snapshot the breakdown first: the invoice guard checks the immutable
	// invoice against remaining sessions x per-session price minus discount.
	if _, e = tx.ExecContext(ctx, `INSERT INTO academy_enrollment_tuition(center,enrollment_id,course_id,enrolled_on,total_sessions,remaining_sessions,session_fee,gross,discount_kind,discount_value,discount_amount,net,payment_kind) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
		c, out.ID, id, quote.EnrolledOn, quote.TotalSessions, quote.RemainingSessions, quote.SessionFee, quote.Gross,
		quote.DiscountKind, quote.DiscountValue, quote.DiscountAmount, quote.Net, quote.PaymentKind); e != nil {
		return out, mapError(e)
	}
	if _, e = tx.ExecContext(ctx, `INSERT INTO tuition_documents(center,enrollment_id,revision,action,amount,discount,actor_id,request_id,fingerprint) VALUES($1,$2,1,'issue',$3,$4,$5,$6,$7)`, c, out.ID, quote.Gross, quote.DiscountAmount, a.ID, v.RequestID, hash); e != nil {
		return out, mapError(e)
	}
	for _, plan := range quote.Installments {
		if _, e = tx.ExecContext(ctx, `INSERT INTO tuition_installments(center,enrollment_id,position,due,amount) VALUES($1,$2,$3,$4,$5)`, c, out.ID, plan.Position, plan.Due, plan.Amount); e != nil {
			return out, mapError(e)
		}
	}
	if _, e = tx.ExecContext(ctx, `INSERT INTO academy_enrollment_requests(center,actor_id,request_id,course_id,enrollment_id,account_id,fingerprint) VALUES($1,$2,$3,$4,$5,$6,$7)`, c, a.ID, v.RequestID, id, out.ID, account, hash); e != nil {
		return out, mapError(e)
	}
	out.Student = v.Student
	out.Name = name
	out.Fee = quote.Gross
	out.Discount = quote.DiscountAmount
	out.EnrolledOn = quote.EnrolledOn
	out.RemainingSessions = quote.RemainingSessions
	out.SessionFee = quote.SessionFee
	out.Net = quote.Net
	out.PaymentKind = quote.PaymentKind
	out.Installments = quote.Installments
	return out, nil
}
func (s Store) enrollment(ctx context.Context, tx *sql.Tx, c, id string) (Enrollment, error) {
	v := Enrollment{}
	e := tx.QueryRowContext(ctx, `SELECT e.id::text,a.username,a.display_name,d.amount,d.discount,coalesce((SELECT sum(amount) FROM tuition_documents WHERE center=e.center AND enrollment_id=e.id AND action='pay'),0)-coalesce((SELECT sum(amount) FROM tuition_documents WHERE center=e.center AND enrollment_id=e.id AND action='reverse'),0),coalesce(t.enrolled_on,e.starts_on)::text,coalesce(t.remaining_sessions,ac.session_count),coalesce(t.session_fee,ac.session_fee),d.amount-d.discount,coalesce((SELECT sum(amount) FROM academy_session_credits WHERE center=e.center AND enrollment_id=e.id AND remedy='credit'),0),coalesce(t.payment_kind,'cash') FROM student_enrollments e JOIN accounts a ON a.id=e.account_id JOIN academy_courses ac ON ac.center=e.center AND ac.year_id=e.year_id JOIN tuition_documents d ON d.center=e.center AND d.enrollment_id=e.id AND d.action='issue' LEFT JOIN academy_enrollment_tuition t ON t.center=e.center AND t.enrollment_id=e.id WHERE e.center=$1 AND e.id::text=$2`, c, id).Scan(&v.ID, &v.Student, &v.Name, &v.Fee, &v.Discount, &v.Paid, &v.EnrolledOn, &v.RemainingSessions, &v.SessionFee, &v.Net, &v.Credit, &v.PaymentKind)
	return v, mapError(e)
}
func (s Store) Enrollments(ctx context.Context, h []byte, c, id string) ([]Enrollment, error) {
	out := []Enrollment{}
	if !uuid.MatchString(id) {
		return out, Invalid
	}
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
	var year string
	e = tx.QueryRowContext(ctx, `SELECT year_id::text FROM academy_courses WHERE center=$1 AND id::text=$2`, c, id).Scan(&year)
	if e != nil {
		return out, mapError(e)
	}
	rows, e := tx.QueryContext(ctx, `SELECT id::text FROM student_enrollments WHERE center=$1 AND year_id=$2 AND deleted_at IS NULL ORDER BY created_at,id`, c, year)
	if e != nil {
		return out, e
	}
	ids := []string{}
	for rows.Next() {
		var id string
		if e = rows.Scan(&id); e != nil {
			rows.Close()
			return out, e
		}
		ids = append(ids, id)
	}
	e = rows.Err()
	rows.Close()
	if e != nil {
		return out, e
	}
	for _, id := range ids {
		v, err := s.enrollment(ctx, tx, c, id)
		if err != nil {
			return out, err
		}
		out = append(out, v)
	}
	return out, nil
}
