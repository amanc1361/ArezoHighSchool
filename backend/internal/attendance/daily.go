package attendance

import (
	"arezo/internal/access"
	"context"
	"database/sql"
	"encoding/json"
	"strings"
	"time"
)

type DailyQuery struct {
	Date, ClassID, Status, Search string
	Page                          int
}
type DailyEntry struct {
	ID             string `json:"id"`
	Title          string `json:"title"`
	ClassTitle     string `json:"classTitle"`
	StartMinute    int    `json:"startMinute"`
	EndMinute      int    `json:"endMinute"`
	Status         string `json:"status"`
	RecordedStatus string `json:"recordedStatus"`
}
type DailyStudent struct {
	DraftAbsent int          `json:"draftAbsent"`
	DraftLate   int          `json:"draftLate"`
	AccountID   int64        `json:"accountId"`
	Name        string       `json:"name"`
	Username    string       `json:"username"`
	Classes     string       `json:"classes"`
	Status      string       `json:"status"`
	Present     int          `json:"present"`
	Absent      int          `json:"absent"`
	Late        int          `json:"late"`
	Excused     int          `json:"excused"`
	Pending     int          `json:"pending"`
	Upcoming    int          `json:"upcoming"`
	Entries     []DailyEntry `json:"entries"`
}
type DailyClass struct {
	ID       string `json:"id"`
	Title    string `json:"title"`
	Students int    `json:"students"`
}
type DailyReport struct {
	Date      string             `json:"date"`
	Today     string             `json:"today"`
	Timezone  string             `json:"timezone"`
	CheckedAt time.Time          `json:"checkedAt"`
	Summary   map[string]int     `json:"summary"`
	Classes   []DailyClass       `json:"classes"`
	Rows      Page[DailyStudent] `json:"rows"`
}

const dailyCTE = `WITH roster AS (
 SELECT en.account_id,cl.id class_id,COALESCE(cl.title,'بدون کلاس') class_title FROM student_enrollments en
 LEFT JOIN student_class_memberships cm ON cm.center=en.center AND cm.enrollment_id=en.id AND cm.deleted_at IS NULL AND $2::date BETWEEN cm.starts_on AND cm.ends_on
 LEFT JOIN education_classes cl ON cl.center=cm.center AND cl.id=cm.class_id
 WHERE en.center=$1 AND en.deleted_at IS NULL AND $2::date BETWEEN en.starts_on AND en.ends_on
 UNION SELECT ps.account_id,s.class_id,s.snapshot->>'classTitle' FROM calendar_published_students ps JOIN calendar_published_sessions s ON s.center=ps.center AND s.id=ps.session_id WHERE s.center=$1 AND s.session_date=$2::date
),people AS (
 SELECT r.account_id,a.display_name,a.username,string_agg(DISTINCT r.class_title,'، ' ORDER BY r.class_title) classes FROM roster r JOIN accounts a ON a.id=r.account_id WHERE ($3='' OR r.class_id::text=$3) GROUP BY r.account_id,a.display_name,a.username
),entries AS (
 SELECT ps.account_id,s.id,s.snapshot->>'offeringTitle' title,s.snapshot->>'classTitle' class_title,s.start_minute,s.end_minute,COALESCE(m.status,'unmarked') recorded_status,
 CASE WHEN s.state='cancelled' THEN 'cancelled' WHEN ar.outcome='not_held' THEN 'not_held' WHEN s.starts_at>now() THEN 'upcoming' WHEN COALESCE(ar.state,'draft')<>'finalized' OR COALESCE(m.status,'unmarked')='unmarked' THEN 'pending' ELSE m.status END status
 FROM calendar_published_students ps JOIN calendar_published_sessions s ON s.center=ps.center AND s.id=ps.session_id
 LEFT JOIN attendance_registers ar ON ar.center=s.center AND ar.session_id=s.id
 LEFT JOIN attendance_marks m ON m.center=ps.center AND m.session_id=ps.session_id AND m.account_id=ps.account_id
 WHERE s.center=$1 AND s.session_date=$2::date AND ($3='' OR s.class_id::text=$3)
),counts AS (
 SELECT p.*,count(*) FILTER(WHERE e.status='present')::int present,count(*) FILTER(WHERE e.status='absent')::int absent,
 count(*) FILTER(WHERE e.status='late')::int late,count(*) FILTER(WHERE e.status='excused')::int excused,
 count(*) FILTER(WHERE e.status='pending')::int pending,count(*) FILTER(WHERE e.status='upcoming')::int upcoming,
 count(*) FILTER(WHERE e.status='pending' AND e.recorded_status='absent')::int draft_absent,count(*) FILTER(WHERE e.status='pending' AND e.recorded_status='late')::int draft_late,
 COALESCE(jsonb_agg(jsonb_build_object('id',e.id,'title',e.title,'classTitle',e.class_title,'startMinute',e.start_minute,'endMinute',e.end_minute,'status',e.status,'recordedStatus',e.recorded_status) ORDER BY e.start_minute,e.id) FILTER(WHERE e.id IS NOT NULL),'[]'::jsonb) entries
 FROM people p LEFT JOIN entries e ON e.account_id=p.account_id GROUP BY p.account_id,p.display_name,p.username,p.classes
),report AS (
 SELECT *,CASE WHEN absent>0 THEN 'absent' WHEN late>0 THEN 'late' WHEN excused>0 THEN 'excused' WHEN pending>0 THEN 'pending' WHEN present>0 THEN 'present' WHEN upcoming>0 THEN 'upcoming' ELSE 'no_sessions' END status FROM counts
) `

func (s Postgres) Daily(ctx context.Context, h []byte, c string, q DailyQuery) (DailyReport, error) {
	if q.Page == 0 {
		q.Page = 1
	}
	out := DailyReport{Summary: map[string]int{}, Classes: []DailyClass{}, Rows: Page[DailyStudent]{Items: []DailyStudent{}, Page: q.Page, PageSize: 30}, CheckedAt: s.now()}
	if q.Page < 1 || q.Page > 10000 || len(q.Search) > 300 || (q.ClassID != "" && !uuid.MatchString(q.ClassID)) {
		return out, Invalid
	}
	if q.Status != "" && !dailyStatus(q.Status) {
		return out, Invalid
	}
	tx, e := s.DB.BeginTx(ctx, &sql.TxOptions{Isolation: sql.LevelRepeatableRead})
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	if _, e = access.Require(ctx, tx, h, c, "attendance.daily"); e != nil {
		return out, e
	}
	if e = tx.QueryRowContext(ctx, "SELECT timezone,to_char(now() AT TIME ZONE timezone,'YYYY-MM-DD') FROM centers WHERE slug=$1", c).Scan(&out.Timezone, &out.Today); e != nil {
		return out, e
	}
	if q.Date == "" {
		q.Date = out.Today
	}
	if _, e = time.Parse("2006-01-02", q.Date); e != nil {
		return out, Invalid
	}
	out.Date = q.Date
	args := []any{c, q.Date, q.ClassID}
	rows, e := tx.QueryContext(ctx, dailyCTE+"SELECT status,count(*) FROM report GROUP BY status", args...)
	if e != nil {
		return out, e
	}
	for rows.Next() {
		var key string
		var n int
		if e = rows.Scan(&key, &n); e != nil {
			rows.Close()
			return out, e
		}
		out.Summary[key] = n
		out.Summary["total"] += n
	}
	e = rows.Err()
	rows.Close()
	if e != nil {
		return out, e
	}
	var draftAbsent, draftLate int
	if e = tx.QueryRowContext(ctx, dailyCTE+"SELECT count(*) FILTER(WHERE draft_absent>0),count(*) FILTER(WHERE draft_late>0) FROM report", args...).Scan(&draftAbsent, &draftLate); e != nil {
		return out, e
	}
	out.Summary["draft_absent"] = draftAbsent
	out.Summary["draft_late"] = draftLate
	rows, e = tx.QueryContext(ctx, dailyCTE+"SELECT class_id::text,min(class_title),count(DISTINCT account_id) FROM roster WHERE class_id IS NOT NULL GROUP BY class_id ORDER BY min(class_title),class_id", args...)
	if e != nil {
		return out, e
	}
	for rows.Next() {
		var v DailyClass
		if e = rows.Scan(&v.ID, &v.Title, &v.Students); e != nil {
			rows.Close()
			return out, e
		}
		out.Classes = append(out.Classes, v)
	}
	e = rows.Err()
	rows.Close()
	if e != nil {
		return out, e
	}
	q.Search = strings.NewReplacer("ي", "ی", "ك", "ک").Replace(strings.TrimSpace(q.Search))
	filter := ` FROM report WHERE ($4='' OR strpos(translate(display_name||' '||username,'يك','یک'),$4)>0) AND ($5='' OR status=$5 OR ($5='draft_absent' AND draft_absent>0) OR ($5='draft_late' AND draft_late>0))`
	args = append(args, q.Search, q.Status)
	if e = tx.QueryRowContext(ctx, dailyCTE+"SELECT count(*)"+filter, args...).Scan(&out.Rows.Total); e != nil {
		return out, e
	}
	last := (out.Rows.Total + out.Rows.PageSize - 1) / out.Rows.PageSize
	if last < 1 {
		last = 1
	}
	if q.Page > last {
		q.Page = last
		out.Rows.Page = last
	}
	rows, e = tx.QueryContext(ctx, dailyCTE+`SELECT account_id,display_name,username,classes,status,present,absent,late,excused,pending,upcoming,draft_absent,draft_late,entries`+filter+" ORDER BY display_name,account_id LIMIT 30 OFFSET $6", append(args, (q.Page-1)*30)...)
	if e != nil {
		return out, e
	}
	defer rows.Close()
	for rows.Next() {
		var v DailyStudent
		var raw []byte
		if e = rows.Scan(&v.AccountID, &v.Name, &v.Username, &v.Classes, &v.Status, &v.Present, &v.Absent, &v.Late, &v.Excused, &v.Pending, &v.Upcoming, &v.DraftAbsent, &v.DraftLate, &raw); e != nil {
			return out, e
		}
		if e = json.Unmarshal(raw, &v.Entries); e != nil {
			return out, e
		}
		out.Rows.Items = append(out.Rows.Items, v)
	}
	return out, rows.Err()
}
func dailyStatus(s string) bool {
	for _, v := range []string{"present", "absent", "late", "excused", "pending", "upcoming", "no_sessions", "draft_absent", "draft_late"} {
		if s == v {
			return true
		}
	}
	return false
}
