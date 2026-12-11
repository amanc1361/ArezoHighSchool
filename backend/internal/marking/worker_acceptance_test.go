package marking

import (
	"context"
	"database/sql"
	"fmt"
)

// Tick is a bounded worker pass, not a promise to exhaust the global queue.
// Other package fixtures share the isolated DB, so worker acceptance drains a
// bounded number of documented 25-sheet passes before asserting completion.
func drainMarkingAcceptance(ctx context.Context, s Store, db *sql.DB) error {
	var total int
	if e := db.QueryRowContext(ctx, "SELECT count(*) FROM marking_sheets s JOIN exam_attempts a ON a.center=s.center AND a.id=s.attempt_id JOIN exams e ON e.center=a.center AND e.id=a.exam_id WHERE e.deleted_at IS NULL").Scan(&total); e != nil {
		return e
	}
	for pass := 0; pass < (total+24)/25+1; pass++ {
		if e := s.Tick(ctx); e != nil {
			return fmt.Errorf("worker pass %d: %w", pass+1, e)
		}
	}
	return nil
}
