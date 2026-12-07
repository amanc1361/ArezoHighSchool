package reports

import (
	"context"
	"database/sql"
)

type Labels struct {
	Year     string `json:"year"`
	Class    string `json:"class"`
	Offering string `json:"offering"`
	Module   string `json:"module"`
}

// A nonempty scoped population proves the selected IDs belong to this reader's
// report. Never resolve arbitrary filter IDs when the authorized source is empty.
func labelsForMatchedReport(ctx context.Context, tx *sql.Tx, c, year, class, offering string, module, matched int) (Labels, error) {
	out := Labels{}
	if matched == 0 {
		return out, nil
	}
	err := tx.QueryRowContext(ctx, `SELECT
 COALESCE((SELECT title FROM education_years WHERE center=$1 AND id::text=$2),''),
 COALESCE((SELECT title FROM education_classes WHERE center=$1 AND id::text=$3),''),
 COALESCE((SELECT title FROM education_offerings WHERE center=$1 AND id::text=$4),''),
 COALESCE((SELECT CASE WHEN $5::int>0 THEN cat.modules->>($5::int-1) ELSE '' END FROM education_offerings o JOIN education_catalog cat ON cat.center=o.center AND cat.id=o.course_id WHERE o.center=$1 AND o.id::text=$4),'')`, c, year, class, offering, module).Scan(&out.Year, &out.Class, &out.Offering, &out.Module)
	return out, err
}
