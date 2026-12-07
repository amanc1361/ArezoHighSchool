package reports

import (
	"arezo/internal/access"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"strconv"
)

func overviewActor(ctx context.Context, tx *sql.Tx, h []byte, c string) (actor, error) {
	a, e := authorize(ctx, tx, h, c)
	if e != nil {
		return a, e
	}
	if !a.all && !a.assigned {
		return a, access.Denied
	}
	return a, nil
}

const overviewSources = ` FROM calendar_published_sessions s
 JOIN education_offerings o ON o.center=s.center AND o.id=s.offering_id
 JOIN education_classes k ON k.center=s.center AND k.id=s.class_id
 JOIN education_years y ON y.center=s.center AND y.id=s.year_id
 WHERE s.center=$1 AND ` + courseAllowed + `
 AND s.session_date BETWEEN $5::date AND $6::date
 AND ($7='' OR s.year_id::text=$7) AND ($8='' OR s.class_id::text=$8) AND ($9='' OR s.offering_id::text=$9)`

func overviewArgs(c string, a actor, q OverviewQuery) []any {
	return []any{c, q.Search, a.ID, !a.all, q.StartsOn, q.EndsOn, q.YearID, q.ClassID, q.OfferingID}
}
func overviewCTE() string {
	return `WITH sessions AS(SELECT s.* ` + overviewSources + `), report AS(
 SELECT s.id,st.account_id,a.username,a.display_name, s.teaching_minutes,` + attendanceStatusSQL + ` status,
 CASE WHEN s.state='scheduled' AND ar.state='finalized' AND ar.outcome='held' AND m.status='late' THEN m.late_minutes ELSE 0 END late_minutes
 FROM sessions s JOIN calendar_published_students st ON st.center=s.center AND st.session_id=s.id
 JOIN accounts a ON a.id=st.account_id
 LEFT JOIN attendance_registers ar ON ar.center=s.center AND ar.session_id=s.id
 LEFT JOIN attendance_marks m ON m.center=s.center AND m.session_id=s.id AND m.account_id=st.account_id
 WHERE ($2='' OR a.display_name ILIKE '%'||$2||'%' OR a.username ILIKE '%'||$2||'%'))`
}

const overviewFocus = `($10='' OR ($10='absent' AND absent>0) OR ($10='late' AND late>0) OR ($10='pending' AND pending>0))`
const overviewGrouped = `, people(account_id,username,display_name,total,present,absent,late,excused,pending,upcoming,cancelled,not_held,marked_minutes,late_minutes,presence_percent) AS(
SELECT account_id,username,display_name,` + attendanceMetrics + ` FROM report GROUP BY account_id,username,display_name)`

func (s Postgres) Overview(ctx context.Context, h []byte, c string, q OverviewQuery, export bool) (Overview, error) {
	out := Overview{Query: q, Rows: Page[OverviewStudent]{Items: []OverviewStudent{}, Page: q.Page, PageSize: 20}, CheckedAt: timestamp()}
	tx, e := s.DB.BeginTx(ctx, &sql.TxOptions{Isolation: sql.LevelRepeatableRead})
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	a, e := overviewActor(ctx, tx, h, c)
	if e != nil {
		return out, e
	}
	out.AssignedOnly = !a.all
	_, e = access.Require(ctx, tx, h, c, "reports.export")
	if e != nil && !errors.Is(e, access.Denied) {
		return out, e
	}
	out.CanExport = e == nil
	if export && !out.CanExport {
		return out, access.Denied
	}
	out.Timezone, _, e = settings(ctx, tx, c)
	if e != nil {
		return out, e
	}
	args := overviewArgs(c, a, q)
	cte := overviewCTE()
	dest := append([]any{&out.Students, &out.Sessions}, summaryDest(&out.Summary)...)
	if e = tx.QueryRowContext(ctx, cte+` SELECT count(DISTINCT account_id),count(DISTINCT id),`+attendanceMetrics+` FROM report`, args...).Scan(dest...); e != nil {
		return out, e
	}
	out.Labels, e = labelsForMatchedReport(ctx, tx, c, q.YearID, q.ClassID, q.OfferingID, q.Module, out.Summary.Total)
	if e != nil {
		return out, e
	}
	args = append(args, q.Focus)
	if e = tx.QueryRowContext(ctx, cte+overviewGrouped+` SELECT count(*) FILTER(WHERE `+overviewFocus+`),count(*) FILTER(WHERE absent>0),count(*) FILTER(WHERE late>0),count(*) FILTER(WHERE pending>0) FROM people`, args...).Scan(&out.Rows.Total, &out.AbsentStudents, &out.LateStudents, &out.PendingStudents); e != nil {
		return out, e
	}
	size, offset := 20, (q.Page-1)*20
	if export {
		if out.Rows.Total > 5000 {
			return out, Limit
		}
		size = 5000
		offset = 0
		out.Rows.Page = 1
		out.Rows.PageSize = 5000
	}
	// Only allowlisted ordering fragments enter SQL; names are stable tie-breakers.
	order := "display_name,username"
	switch q.Order {
	case "absent":
		order = "absent DESC,late DESC,display_name,username"
	case "late":
		order = "late_minutes DESC,late DESC,display_name,username"
	}
	rows, e := tx.QueryContext(ctx, cte+overviewGrouped+` SELECT username,display_name,total,present,absent,late,excused,pending,upcoming,cancelled,not_held,marked_minutes,late_minutes,presence_percent FROM people WHERE `+overviewFocus+` ORDER BY `+order+` LIMIT $11 OFFSET $12`, append(args, size, offset)...)
	if e != nil {
		return out, e
	}
	defer rows.Close()
	for rows.Next() {
		var v OverviewStudent
		dest := append([]any{&v.Student, &v.Name}, summaryDest(&v.Summary)...)
		if e = rows.Scan(dest...); e != nil {
			return out, e
		}
		out.Rows.Items = append(out.Rows.Items, v)
	}
	return out, rows.Err()
}

func (s Postgres) OverviewOptions(ctx context.Context, h []byte, c, kind string, q OverviewQuery, learning bool) (Page[OverviewChoice], error) {
	out := Page[OverviewChoice]{Items: []OverviewChoice{}, Page: q.Page, PageSize: 20}
	tx, e := s.DB.BeginTx(ctx, &sql.TxOptions{Isolation: sql.LevelRepeatableRead})
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	a, e := overviewActor(ctx, tx, h, c)
	if e != nil {
		return out, e
	}
	columns := "y.id::text id,y.title title,y.starts_on::text detail"
	switch kind {
	case "years":
		q.YearID = ""
		q.ClassID = ""
		q.OfferingID = ""
	case "classes":
		columns = "k.id::text id,k.title title,y.title detail"
		q.ClassID = ""
		q.OfferingID = ""
	case "courses":
		columns = "o.id::text id,o.title title,k.title||' · '||y.title detail"
		q.OfferingID = ""
	}
	sourceSQL := overviewSources
	modulesColumn := "'[]'::jsonb"
	args := overviewArgs(c, a, q)
	offsetParameter := 10
	if learning {
		sourceSQL = learningOverviewSources
		args = append(args, 0)
		offsetParameter = 11
		if kind == "courses" {
			modulesColumn = "cat.modules"
		}
	}
	source := `WITH options AS(SELECT DISTINCT ` + columns + "," + modulesColumn + " modules" + sourceSQL + `)`
	where := ` WHERE ($2='' OR title ILIKE '%'||$2||'%' OR detail ILIKE '%'||$2||'%' OR id=$2)`
	if e = tx.QueryRowContext(ctx, source+` SELECT count(*) FROM options`+where, args...).Scan(&out.Total); e != nil {
		return out, e
	}
	rows, e := tx.QueryContext(ctx, source+` SELECT id,title,detail,modules FROM options`+where+` ORDER BY title,id LIMIT 20 OFFSET $`+strconv.Itoa(offsetParameter), append(args, (q.Page-1)*20)...)
	if e != nil {
		return out, e
	}
	defer rows.Close()
	for rows.Next() {
		var v OverviewChoice
		var raw []byte
		if e = rows.Scan(&v.ID, &v.Title, &v.Detail, &raw); e != nil {
			return out, e
		}
		if e = json.Unmarshal(raw, &v.Modules); e != nil {
			return out, e
		}
		v.Active = true
		out.Items = append(out.Items, v)
	}
	return out, rows.Err()
}
