package weekly

import (
	"arezo/internal/access"
	"arezo/internal/attendance"
	"context"
	"database/sql"
	"errors"
	"sync"
	"testing"
	"time"
)

func testAttendanceRegister(t *testing.T, db *sql.DB, c, pub string, admin, teacher, student, viewer []byte) {
	t.Helper()
	ctx := context.Background()
	exec := func(q string, args ...any) {
		t.Helper()
		if _, e := db.Exec(q, args...); e != nil {
			t.Fatal(e)
		}
	}
	uid := func() string {
		var id string
		if e := db.QueryRow("SELECT gen_random_uuid()::text").Scan(&id); e != nil {
			t.Fatal(e)
		}
		return id
	}
	exec("UPDATE memberships SET grants=grants||ARRAY['attendance.view','attendance.manage','attendance.reopen'] WHERE center=$1 AND account_id=(SELECT account_id FROM sessions WHERE token_hash=$2)", c, admin)
	exec("UPDATE memberships SET grants=array_append(grants,'attendance.view') WHERE center=$1 AND account_id=(SELECT account_id FROM sessions WHERE token_hash=$2)", c, viewer)
	var id string
	var starts, ends time.Time
	if e := db.QueryRow("SELECT id,starts_at,ends_at FROM calendar_published_sessions WHERE center=$1 AND publication_id=$2", c, pub).Scan(&id, &starts, &ends); e != nil {
		t.Fatal(e)
	}
	now := starts.Add(-time.Minute)
	s := attendance.Service{Repository: attendance.Postgres{DB: db, Now: func() time.Time { return now }}}
	detail, e := s.Detail(ctx, admin, c, id, "", 1, 1)
	if e != nil || len(detail.Students.Items) != 1 || detail.Session.CanRecord {
		t.Fatal(detail, e)
	}
	account := detail.Students.Items[0].AccountID
	cmd := attendance.Command{RequestID: uid(), Action: "save", Marks: []attendance.Mark{{AccountID: account, Status: "present"}}}
	if _, e = s.Apply(ctx, admin, c, id, cmd); e == nil {
		t.Fatal("future write accepted")
	}
	if _, e = s.Detail(ctx, student, c, id, "", 1, 1); !errors.Is(e, access.Denied) {
		t.Fatal("student roster exposure", e)
	}
	if _, e = s.Apply(ctx, viewer, c, id, cmd); !errors.Is(e, access.Denied) {
		t.Fatal("viewer write", e)
	}
	now = starts.Add(time.Minute)
	if revision, e := s.Apply(ctx, teacher, c, id, cmd); e != nil || revision != 1 {
		t.Fatal(revision, e)
	}
	if revision, e := s.Apply(ctx, teacher, c, id, cmd); e != nil || revision != 1 {
		t.Fatal("replay", revision, e)
	}
	// Incomplete marks never become present automatically; foreign roster IDs roll back.
	bad := cmd
	bad.RequestID = uid()
	bad.ExpectedRevision = 1
	bad.Marks = []attendance.Mark{{AccountID: account + 999999, Status: "present"}}
	if _, e = s.Apply(ctx, admin, c, id, bad); e == nil {
		t.Fatal("foreign roster accepted")
	}
	finalize := attendance.Command{RequestID: uid(), Action: "finalize", ExpectedRevision: 1, Outcome: "held", Reason: "پایان جلسه"}
	if _, e = s.Apply(ctx, teacher, c, id, finalize); e == nil {
		t.Fatal("premature finalize")
	}
	now = ends.Add(time.Minute)
	if revision, e := s.Apply(ctx, teacher, c, id, finalize); e != nil || revision != 2 {
		t.Fatal(revision, e)
	}
	changed := cmd
	changed.RequestID = uid()
	changed.ExpectedRevision = 2
	if _, e = s.Apply(ctx, teacher, c, id, changed); e == nil {
		t.Fatal("finalized mutation")
	}
	reopen := attendance.Command{RequestID: uid(), Action: "reopen", ExpectedRevision: 2, Reason: "اصلاح با سند"}
	if _, e = s.Apply(ctx, teacher, c, id, reopen); !errors.Is(e, access.Denied) {
		t.Fatal("teacher reopen", e)
	}
	if revision, e := s.Apply(ctx, admin, c, id, reopen); e != nil || revision != 3 {
		t.Fatal(revision, e)
	}
	// Concurrent editors sharing a revision: exactly one write succeeds.
	var wg sync.WaitGroup
	results := make(chan error, 2)
	for i := 0; i < 2; i++ {
		edit := attendance.Command{RequestID: uid(), Action: "save", ExpectedRevision: 3, Marks: []attendance.Mark{{AccountID: account, Status: "late", LateMinutes: i + 1, Note: "اصلاح"}}}
		wg.Add(1)
		go func() { defer wg.Done(); _, e := s.Apply(ctx, teacher, c, id, edit); results <- e }()
	}
	wg.Wait()
	close(results)
	success := 0
	for e := range results {
		if e == nil {
			success++
		} else if !errors.Is(e, attendance.Conflict) {
			t.Fatal(e)
		}
	}
	if success != 1 {
		t.Fatal(success)
	}
	// Freeze names and expose before/after audit; no deletion of history is allowed.
	exec("UPDATE accounts SET display_name='نام تغییرکرده' WHERE id=$1", account)
	detail, e = s.Detail(ctx, teacher, c, id, "", 1, 1)
	if e != nil || detail.Students.Items[0].Name == "نام تغییرکرده" || len(detail.Events.Items[0].Changes) != 1 || detail.Session.Revision != 4 {
		t.Fatal(detail, e)
	}
	if _, e = db.Exec("DELETE FROM attendance_events WHERE center=$1", c); e == nil {
		t.Fatal("history deleted")
	}
	// Additional fixture roster members exercise page boundaries, preserving prior marks.
	exec(`INSERT INTO accounts(username,display_name,password_hash) SELECT $1||'-extra-'||n,'هنرجو '||n,'unused' FROM generate_series(1,34)n`, c)
	exec(`INSERT INTO calendar_published_students(center,session_id,account_id) SELECT $1,$2,id FROM accounts WHERE username LIKE $1||'-extra-%'`, c, id)
	detail, e = s.Detail(ctx, teacher, c, id, "", 1, 1)
	if e != nil || len(detail.Students.Items) != 30 || detail.Students.Total != 35 {
		t.Fatal(detail, e)
	}
	finalize.RequestID = uid()
	finalize.ExpectedRevision = 4
	if _, e = s.Apply(ctx, teacher, c, id, finalize); e == nil {
		t.Fatal("unmarked finalized")
	}
	// A not-held result cannot erase already recorded attendance.
	finalize.Outcome = "not_held"
	finalize.RequestID = uid()
	if _, e = s.Apply(ctx, teacher, c, id, finalize); e == nil {
		t.Fatal("not-held erased marks")
	}
	changed.ExpectedRevision = 4
	changed.RequestID = uid()
	changed.Marks = []attendance.Mark{{AccountID: account, Status: "unmarked"}}
	if _, e = s.Apply(ctx, teacher, c, id, changed); e != nil {
		t.Fatal(e)
	}
	finalize.ExpectedRevision = 5
	finalize.RequestID = uid()
	if revision, e := s.Apply(ctx, teacher, c, id, finalize); e != nil || revision != 6 {
		t.Fatal(revision, e)
	}
	if _, e = s.Detail(ctx, teacher, "school", id, "", 1, 1); e == nil {
		t.Fatal("cross-center exposure")
	}
}
