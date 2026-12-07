package reports

import (
	"context"
	"database/sql"
)

// Saturday-based weeks share the report's authorization, effective date bounds,
// offering selection and repeatable-read snapshot. Empty weeks remain explicit.
func readAttendanceWeeks(ctx context.Context, tx *sql.Tx, cte string, args []any) ([]AttendanceWeek, error) {
	out := []AttendanceWeek{}
	rows, err := tx.QueryContext(ctx, cte+`, weeks AS (
 SELECT ($5::date-((extract(dow FROM $5::date)::int+1)%7))+n*7 week_on
 FROM generate_series(0,($6::date-($5::date-((extract(dow FROM $5::date)::int+1)%7)))/7) AS series(n)
 ) SELECT greatest(w.week_on,$5::date)::text,least(w.week_on+6,$6::date)::text,`+attendanceMetrics+`
 FROM weeks w LEFT JOIN report r ON r.session_date::date BETWEEN w.week_on AND w.week_on+6
 GROUP BY w.week_on ORDER BY w.week_on`, args...)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		var v AttendanceWeek
		dest := append([]any{&v.StartsOn, &v.EndsOn}, summaryDest(&v.Summary)...)
		if err = rows.Scan(dest...); err != nil {
			return out, err
		}
		out = append(out, v)
	}
	return out, rows.Err()
}
