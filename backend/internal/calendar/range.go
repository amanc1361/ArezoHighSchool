package calendar

import (
	"context"
	"database/sql"
)

// FullDayClosures is consumed inside a caller-owned staff transaction. Only
// explicit center-wide, all-day constraints suppress recurring occurrences.
func FullDayClosures(ctx context.Context, tx *sql.Tx, c, year, start, end string) ([]Record, error) {
	out := []Record{}
	rows, e := tx.QueryContext(ctx, "SELECT "+columns+joins+` WHERE b.center=$1 AND b.year_id::text=$2 AND b.active AND b.deleted_at IS NULL AND b.scope='center' AND b.start_minute=0 AND b.end_minute=1440 AND b.starts_on<=$4::date AND b.ends_on>=$3::date ORDER BY b.title,b.id`, c, year, start, end)
	if e != nil {
		return out, e
	}
	defer rows.Close()
	for rows.Next() {
		v, e := scan(rows)
		if e != nil {
			return out, e
		}
		out = append(out, v)
	}
	return out, rows.Err()
}
