package notifications

import (
	"arezo/internal/access"
	"arezo/migrations"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	_ "github.com/lib/pq"
	"os"
	"testing"
)

type fakeSender struct {
	state string
	calls int
}

func (s *fakeSender) SendNotification(context.Context, string, string, string, map[string]string) (string, string, string) {
	s.calls++
	return s.state, "provider-test", ""
}
func TestNotificationCenterPostgres(t *testing.T) {
	url := os.Getenv("AREZO_TEST_DATABASE_URL")
	if url == "" {
		t.Skip("requires isolated PostgreSQL")
	}
	ctx := context.Background()
	db, e := sql.Open("postgres", url)
	if e != nil {
		t.Fatal(e)
	}
	defer db.Close()
	if e = migrations.Apply(ctx, db, true); e != nil {
		t.Fatal(e)
	}
	uid := func() string {
		var id string
		if e := db.QueryRow("SELECT gen_random_uuid()::text").Scan(&id); e != nil {
			t.Fatal(e)
		}
		return id
	}
	c := "notice-" + uid()
	exec := func(q string, args ...any) {
		t.Helper()
		if _, e := db.Exec(q, args...); e != nil {
			t.Fatal(e)
		}
	}
	exec("INSERT INTO centers(slug,title,description,position) VALUES($1,'مرکز آزمایشی اعلان','',99)", c)
	ids := []int64{}
	hashes := [][]byte{}
	for _, role := range []string{"admin", "student", "guardian", "teacher"} {
		var id int64
		name := c + role
		if e = db.QueryRow("INSERT INTO accounts(username,display_name,password_hash) VALUES($1,$2,'test') RETURNING id", name, role).Scan(&id); e != nil {
			t.Fatal(e)
		}
		ids = append(ids, id)
		exec("INSERT INTO memberships(account_id,center,role) VALUES($1,$2,$3)", id, c, role)
		h := sha256.Sum256([]byte(name))
		hashes = append(hashes, h[:])
		exec("INSERT INTO sessions(token_hash,account_id,center,expires_at) VALUES($1,$2,$3,now()+interval '1 hour')", h[:], id, c)
	}
	exec("INSERT INTO guardian_links(center,guardian_id,student_id,kind,starts_on,ends_on,view_enrollment) VALUES($1,$2,$3,'mother',current_date-1,current_date+1,true)", c, ids[2], ids[1])
	sender := &fakeSender{state: "accepted"}
	s := Store{DB: db, Sender: sender, Center: c}
	if _, e = s.Rules(ctx, hashes[1], c); !errors.Is(e, access.Denied) {
		t.Fatal("student rule access", e)
	}
	if _, e = s.Rules(ctx, hashes[0], "school"); !errors.Is(e, access.Denied) {
		t.Fatal("cross-center access", e)
	}
	cfg := Default("enrollment.changed")
	cfg.Enabled = true
	cfg.Channels = []string{"sms", "inapp"}
	p := Change{RequestID: uid(), Config: cfg}
	rev, e := s.Save(ctx, hashes[0], c, "enrollment.changed", p)
	if e != nil || rev != 1 {
		t.Fatal(rev, e)
	}
	if r, e := s.Save(ctx, hashes[0], c, "enrollment.changed", p); e != nil || r != 1 {
		t.Fatal("replay", r, e)
	}
	bad := p
	bad.RequestID = uid()
	if _, e = s.Save(ctx, hashes[0], c, "enrollment.changed", bad); !errors.Is(e, Conflict) {
		t.Fatal("stale", e)
	}
	if _, e = s.Preview(ctx, hashes[0], c, "enrollment.changed", cfg); e != nil {
		t.Fatal(e)
	}
	var n int
	db.QueryRow("SELECT count(*) FROM notification_events WHERE center=$1", c).Scan(&n)
	if n != 0 {
		t.Fatal("preview emitted event")
	}
	capture := func() string {
		t.Helper()
		key := uid()
		exec("SELECT notification_capture($1,'enrollment.changed',$2,$3,$4)", c, key, uid(), ids[1])
		var id string
		if e = db.QueryRow("SELECT id FROM notification_events WHERE center=$1 AND source_key=$2", c, key).Scan(&id); e != nil {
			t.Fatal(e)
		}
		return id
	}
	if e = s.Tick(ctx); e != nil {
		t.Fatal("idle tick", e)
	}
	first := capture()
	if e = s.Tick(ctx); e != nil {
		t.Fatal(e)
	}
	for n := 0; n < 6; n++ {
		if e = s.Tick(ctx); e != nil {
			t.Fatal(e)
		}
	}
	if sender.calls != 0 {
		t.Fatal("missing phones sent")
	}
	inbox, e := s.List(ctx, hashes[2], c, false, 1, "", "", "")
	if e != nil || inbox.Total != 1 {
		t.Fatal("guardian inbox", inbox, e)
	}
	unread, e := s.List(ctx, hashes[2], c, false, 1, "", "unread", "")
	if e != nil || unread.Total != 1 || len(unread.Items) != 1 || unread.Items[0].ID != inbox.Items[0].ID {
		t.Fatal("guardian unread inbox", unread, e)
	}
	if e = s.Read(ctx, hashes[1], c, inbox.Items[0].ID); e == nil {
		t.Fatal("foreign read")
	}
	if e = s.Read(ctx, hashes[2], c, inbox.Items[0].ID); e != nil {
		t.Fatal(e)
	}
	unread, e = s.List(ctx, hashes[2], c, false, 1, "", "unread", "")
	if e != nil || unread.Total != 0 || len(unread.Items) != 0 {
		t.Fatal("read item in unread inbox", unread, e)
	}
	exec("UPDATE guardian_links SET active=false WHERE center=$1", c)
	inbox, e = s.List(ctx, hashes[2], c, false, 1, "", "", "")
	if e != nil || inbox.Total != 0 {
		t.Fatal("revoked stale inbox", inbox, e)
	}
	exec("UPDATE guardian_links SET active=true WHERE center=$1", c)
	for _, id := range []int64{ids[1], ids[2]} {
		exec("UPDATE accounts SET mobile=$2 WHERE id=$1", id, fmt.Sprintf("09%09d", id))
	}
	sender.state = "uncertain"
	second := capture()
	if e = s.Expand(ctx); e != nil {
		t.Fatal(e)
	}
	for i := 0; i < 6; i++ {
		if e = s.Tick(ctx); e != nil {
			t.Fatal(e)
		}
	}
	calls := sender.calls
	if calls != 2 {
		t.Fatal("uncertain send count", calls)
	}
	for i := 0; i < 3; i++ {
		if e = s.Tick(ctx); e != nil {
			t.Fatal(e)
		}
	}
	if sender.calls != calls {
		t.Fatal("uncertain auto-retried")
	}
	var d Delivery
	if e = db.QueryRow("SELECT id,updated_at FROM notification_deliveries WHERE event_id=$1 AND account_id=$2 AND channel='sms'", second, ids[1]).Scan(&d.ID, &d.UpdatedAt); e != nil {
		t.Fatal(e)
	}
	action := Action{RequestID: uid(), Action: "retry", Reason: "بررسی وضعیت در شبیه‌ساز", ExpectedAt: d.UpdatedAt}
	if e = s.Action(ctx, hashes[0], c, d.ID, action); e == nil {
		t.Fatal("uncertain without consent")
	}
	action.ConfirmUncertain = true
	if e = s.Action(ctx, hashes[0], c, d.ID, action); e != nil {
		t.Fatal(e)
	}
	if e = s.Action(ctx, hashes[0], c, d.ID, action); e != nil {
		t.Fatal("retry replay", e)
	}
	sender.state = "accepted"
	if e = s.Tick(ctx); e != nil {
		t.Fatal(e)
	}
	if sender.calls != calls+1 {
		t.Fatal("retry count", sender.calls)
	}
	third := capture()
	if e = s.Expand(ctx); e != nil {
		t.Fatal(e)
	}
	p.Revision = 1
	p.RequestID = uid()
	p.Config.Enabled = false
	if _, e = s.Save(ctx, hashes[0], c, "enrollment.changed", p); e != nil {
		t.Fatal(e)
	}
	for i := 0; i < 5; i++ {
		if e = s.Tick(ctx); e != nil {
			t.Fatal(e)
		}
	}
	if e = db.QueryRow("SELECT count(*) FROM notification_deliveries WHERE event_id=$1 AND state='cancelled'", third).Scan(&n); e != nil || n != 4 {
		t.Fatal("disabled pending", n, e)
	}
	tx, e := db.BeginTx(ctx, nil)
	if e != nil {
		t.Fatal(e)
	}
	raw, _ := json.Marshal(cfg)
	_, e = tx.Exec("UPDATE notification_rules SET config=$2 WHERE center=$1", c, string(raw))
	if e != nil {
		t.Fatal(e)
	}
	key := uid()
	if _, e = tx.Exec("SELECT notification_capture($1,'enrollment.changed',$2,$3,$4)", c, key, uid(), ids[1]); e != nil {
		t.Fatal(e)
	}
	tx.Rollback()
	if e = db.QueryRow("SELECT count(*) FROM notification_events WHERE center=$1 AND source_key=$2", c, key).Scan(&n); e != nil || n != 0 {
		t.Fatal("rollback capture", n, e)
	}
	// Event payload has only typed source identifiers and approved rule text.
	var privacy bool
	if e = db.QueryRow("SELECT NOT(config::text LIKE '%privateNote%') FROM notification_events WHERE id=$1", first).Scan(&privacy); e != nil || !privacy {
		t.Fatal(privacy, e)
	}
}
