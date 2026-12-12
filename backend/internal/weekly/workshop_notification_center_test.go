package weekly

import (
	"arezo/internal/notifications"
	"context"
	"database/sql"
	"testing"
)

func prepareWorkshopNotification(t *testing.T, db *sql.DB, h []byte, c, id string) func(*testing.T) {
	t.Helper()
	ctx := context.Background()
	if _, e := db.Exec("UPDATE memberships SET grants=grants||ARRAY['notifications.manage'] WHERE center=$1 AND account_id=(SELECT account_id FROM sessions WHERE token_hash=$2)", c, h); e != nil {
		t.Fatal(e)
	}
	cfg := notifications.Default("attendance.finalized")
	cfg.Enabled = true
	cfg.Channels = []string{"sms", "inapp"}
	cfg.Audiences = []string{"student", "teacher", "admin"}
	var request string
	db.QueryRow("SELECT gen_random_uuid()::text").Scan(&request)
	store := notifications.Store{DB: db, Center: c}
	if _, e := store.Save(ctx, h, c, "attendance.finalized", notifications.Change{RequestID: request, Config: cfg}); e != nil {
		t.Fatal(e)
	}
	return func(t *testing.T) {
		var n int
		var ev string
		if e := db.QueryRow("SELECT id FROM notification_events WHERE center=$1 AND kind='attendance.finalized' AND entity_id=$2", c, id).Scan(&ev); e != nil {
			t.Fatal("real finalize capture", e)
		}
		if e := db.QueryRow("SELECT count(*) FROM notification_targets WHERE event_id=$1", ev).Scan(&n); e != nil || n != 21 {
			t.Fatal("real published roster", n, e)
		}
		// Other tests may leave events in this isolated DB; drain a bounded batch.
		for i := 0; i < 200; i++ {
			if e := store.Tick(ctx); e != nil {
				t.Fatal(e)
			}
		}
		if e := db.QueryRow("SELECT count(*) FROM notification_deliveries WHERE event_id=$1 AND channel='inapp' AND state='available'", ev).Scan(&n); e != nil || n != 22 {
			t.Fatal("in-app independent", n, e)
		}
		if e := db.QueryRow("SELECT count(*) FROM notification_deliveries WHERE event_id=$1 AND channel='sms' AND state='blocked'", ev).Scan(&n); e != nil || n != 22 {
			t.Fatal("missing SMS isolated", n, e)
		}
	}
}
