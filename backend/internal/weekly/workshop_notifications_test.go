package weekly

import (
	"arezo/internal/attendance"
	"context"
	"database/sql"
	"testing"
)

func verifyWorkshopNotification(t *testing.T, db *sql.DB, store attendance.Service, actor []byte, center, session string, command attendance.Command) {
	t.Helper()
	ctx := context.Background()
	assertCount := func(want int) {
		t.Helper()
		var n int
		if e := db.QueryRow("SELECT count(*) FROM attendance_notification_outbox WHERE center=$1 AND session_id=$2", center, session).Scan(&n); e != nil || n != want {
			t.Fatalf("outbox count=%d want=%d: %v", n, want, e)
		}
	}
	assertCount(1) // draft saves and the losing concurrent save do not notify.
	var kind, outcome string
	var revision int
	if e := db.QueryRow(`SELECT o.kind,o.outcome,o.revision FROM attendance_notification_outbox o JOIN attendance_events e ON e.id=o.source_event_id AND e.center=o.center AND e.session_id=o.session_id AND e.revision=o.revision WHERE o.center=$1 AND o.session_id=$2`, center, session).Scan(&kind, &outcome, &revision); e != nil || kind != "attendance.finalized" || outcome != "held" || revision != 3 {
		t.Fatal(kind, outcome, revision, e)
	}
	if rev, e := store.Apply(ctx, actor, center, session, command); e != nil || rev != 3 {
		t.Fatal("finalize replay", rev, e)
	}
	assertCount(1)
	stale := command
	stale.RequestID = "00000000-0000-4000-8000-000000000043"
	if _, e := store.Apply(ctx, actor, center, session, stale); e == nil {
		t.Fatal("stale finalize accepted")
	}
	assertCount(1)

	// Exercise capture and rollback in the same transaction as the register/audit.
	tx, e := db.BeginTx(ctx, nil)
	if e != nil {
		t.Fatal(e)
	}
	defer tx.Rollback()
	must := func(q string, args ...any) {
		t.Helper()
		if _, e := tx.ExecContext(ctx, q, args...); e != nil {
			t.Fatal(e)
		}
	}
	must("UPDATE attendance_registers SET revision=4,state='draft',outcome='' WHERE center=$1 AND session_id=$2", center, session)
	must(`INSERT INTO attendance_events(center,session_id,actor_id,action,reason,revision,changes) SELECT center,session_id,actor_id,'reopen','private test reason',4,'[]' FROM attendance_events WHERE center=$1 AND session_id=$2 AND revision=3`, center, session)
	var n int
	if e = tx.QueryRowContext(ctx, "SELECT count(*) FROM attendance_notification_outbox WHERE center=$1 AND session_id=$2 AND kind='attendance.reopened' AND revision=4 AND outcome=''", center, session).Scan(&n); e != nil || n != 1 {
		t.Fatal("reopen event", n, e)
	}
	must("UPDATE attendance_registers SET revision=5,state='finalized',outcome='not_held' WHERE center=$1 AND session_id=$2", center, session)
	must(`INSERT INTO attendance_events(center,session_id,actor_id,action,reason,revision,changes) SELECT center,session_id,actor_id,'finalize','private test reason',5,'[]' FROM attendance_events WHERE center=$1 AND session_id=$2 AND revision=3`, center, session)
	if e = tx.QueryRowContext(ctx, "SELECT count(*) FROM attendance_notification_outbox WHERE center=$1 AND session_id=$2 AND kind='attendance.finalized' AND revision=5 AND outcome='not_held'", center, session).Scan(&n); e != nil || n != 1 {
		t.Fatal("not-held event", n, e)
	}
	if e = tx.Rollback(); e != nil {
		t.Fatal(e)
	}
	assertCount(1)
	if e = db.QueryRow("SELECT revision FROM attendance_registers WHERE center=$1 AND session_id=$2", center, session).Scan(&revision); e != nil || revision != 3 {
		t.Fatal("rollback register", revision, e)
	}

	// A capture failure must also roll back its source audit, not leave a split write.
	tx, e = db.BeginTx(ctx, nil)
	if e != nil {
		t.Fatal(e)
	}
	defer tx.Rollback()
	_, e = tx.ExecContext(ctx, `INSERT INTO attendance_events(center,session_id,actor_id,action,reason,revision,changes) SELECT center,session_id,actor_id,'finalize','duplicate event',3,'[]' FROM attendance_events WHERE center=$1 AND session_id=$2 AND revision=3`, center, session)
	if e == nil {
		t.Fatal("duplicate revision event accepted")
	}
	tx.Rollback()
	if e = db.QueryRow("SELECT count(*) FROM attendance_events WHERE center=$1 AND session_id=$2", center, session).Scan(&n); e != nil || n != 3 {
		t.Fatal("capture failure leaked source event", n, e)
	}
	if _, e = db.Exec("UPDATE attendance_notification_outbox SET outcome='not_held' WHERE center=$1 AND session_id=$2", center, session); e == nil {
		t.Fatal("outbox event mutation allowed")
	}
	if _, e = db.Exec("DELETE FROM attendance_notification_outbox WHERE center=$1 AND session_id=$2", center, session); e == nil {
		t.Fatal("outbox event deletion allowed")
	}
	assertCount(1)
}
