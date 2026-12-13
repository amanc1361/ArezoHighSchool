package attendance

import (
	"arezo/internal/access"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"errors"
	"github.com/lib/pq"
	"sort"
)

func (s Postgres) Apply(ctx context.Context, h []byte, c, id string, cmd Command) (revision int, result error) {
	defer func() {
		var pe *pq.Error
		if errors.As(result, &pe) && (pe.Code == "23505" || pe.Code == "40001" || pe.Code == "40P01") {
			result = Conflict
		}
	}()
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return 0, e
	}
	defer tx.Rollback()
	if _, e = tx.ExecContext(ctx, "SELECT pg_advisory_xact_lock(hashtext($1))", c+":calendar:publication"); e != nil {
		return 0, e
	}
	// Serialize initial creation as well as later saves. Published session row locks
	// also coordinate with withdrawal; authorization is rechecked in this transaction.
	if _, e = tx.ExecContext(ctx, "SELECT pg_advisory_xact_lock(hashtext($1))", c+":attendance:"+id); e != nil {
		return 0, e
	}
	a, e := authorize(ctx, tx, h, c)
	if e != nil {
		return 0, e
	}
	v, e := readSession(ctx, tx, c, id, a, s.now())
	if e != nil {
		return 0, e
	}
	if cmd.Action == "assign" {
		if !a.manage {
			return 0, access.Denied
		}
	} else if cmd.Action == "reopen" {
		if !a.reopen {
			return 0, access.Denied
		}
	} else if !a.manage {
		if !a.canAssigned {
			return 0, access.Denied
		}
		var assigned bool
		if e = tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT FROM calendar_published_instructors WHERE center=$1 AND session_id::text=$2 AND account_id=$3)", c, id, a.ID).Scan(&assigned); e != nil {
			return 0, e
		}
		if !assigned {
			return 0, access.Denied
		}
	}
	sort.Slice(cmd.Marks, func(i, j int) bool { return cmd.Marks[i].AccountID < cmd.Marks[j].AccountID })
	raw, _ := json.Marshal(struct {
		Session string
		Command Command
	}{id, cmd})
	hash := sha256.Sum256(raw)
	var fingerprint []byte
	e = tx.QueryRowContext(ctx, "SELECT revision,fingerprint FROM attendance_commands WHERE center=$1 AND actor_id=$2 AND request_id=$3", c, a.ID, cmd.RequestID).Scan(&revision, &fingerprint)
	if e == nil {
		if string(fingerprint) != string(hash[:]) {
			return 0, Conflict
		}
		return revision, nil
	}
	if e != sql.ErrNoRows {
		return 0, e
	}
	var state string
	if e = tx.QueryRowContext(ctx, "SELECT state FROM calendar_published_sessions WHERE center=$1 AND id::text=$2 FOR UPDATE", c, id).Scan(&state); e != nil {
		return 0, e
	}
	if v.Revision != cmd.ExpectedRevision {
		return 0, Conflict
	}
	if !a.manage && cmd.Action != "reopen" && !v.assignedForWrite {
		return 0, access.Denied
	}
	if state != "scheduled" {
		return 0, RuleError{"برای جلسهٔ لغوشده نمی‌توان دفتر حضور و غیاب ثبت کرد."}
	}
	if cmd.Action == "reopen" {
		var linked bool
		if e = tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT FROM calendar_session_changes WHERE center=$1 AND source_id::text=$2 AND replacement_id IS NOT NULL)", c, id).Scan(&linked); e != nil {
			return 0, e
		}
		if linked {
			return 0, RuleError{"این جلسه جایگزین یا جبرانی دارد؛ سابقهٔ مبدأ قابل بازگشایی نیست."}
		}
		if !v.CanReopen {
			return 0, RuleError{"فقط دفتر نهایی قابل بازگشایی است."}
		}
	} else {
		if !v.CanRecord {
			return 0, RuleError{"ثبت فقط پس از شروع جلسه و در دفتر باز مجاز است."}
		}
		if cmd.Action == "finalize" && !v.CanFinalize {
			return 0, RuleError{"نهایی‌سازی پس از پایان زمان جلسه مجاز است."}
		}
	}
	if _, e = tx.ExecContext(ctx, "INSERT INTO attendance_registers(center,session_id) VALUES($1,$2) ON CONFLICT DO NOTHING", c, id); e != nil {
		return 0, e
	}
	if cmd.Action == "assign" {
		var name string
		e = tx.QueryRowContext(ctx, `SELECT t.display_name FROM calendar_published_instructors i JOIN accounts t ON t.id=i.account_id
 WHERE i.center=$1 AND i.session_id=$2 AND i.instructor_id=$3 AND EXISTS(SELECT FROM effective_permissions p WHERE p.center=i.center AND p.account_id=i.account_id AND p.code='attendance.record')`, c, id, cmd.LeadID).Scan(&name)
		if e == sql.ErrNoRows {
			return 0, RuleError{"دبیر باید به همین جلسه تخصیص داشته باشد و مجوز ثبت داشته باشد."}
		}
		if e != nil {
			return 0, e
		}
		if cmd.LeadID == v.LeadID {
			return 0, Invalid
		}
		if _, e = tx.ExecContext(ctx, "UPDATE attendance_registers SET lead_id=$3 WHERE center=$1 AND session_id=$2", c, id, cmd.LeadID); e != nil {
			return 0, e
		}
		cmd.Reason = "مسئول ثبت حضور و غیاب: " + name
	} else if v.LeadID == "" && cmd.Action != "reopen" && a.canAssigned {
		if _, e = tx.ExecContext(ctx, `UPDATE attendance_registers r SET lead_id=i.instructor_id FROM calendar_published_instructors i WHERE r.center=$1 AND r.session_id=$2 AND i.center=r.center AND i.session_id=r.session_id AND i.account_id=$3`, c, id, a.ID); e != nil {
			return 0, e
		}
	}
	// Freeze names for every member of the published roster on the first write.
	if _, e = tx.ExecContext(ctx, `INSERT INTO attendance_marks(center,session_id,account_id,student_name) SELECT p.center,p.session_id,p.account_id,a.display_name FROM calendar_published_students p JOIN accounts a ON a.id=p.account_id WHERE p.center=$1 AND p.session_id::text=$2 ON CONFLICT DO NOTHING`, c, id); e != nil {
		return 0, e
	}
	changes := []Change{}
	for _, m := range cmd.Marks {
		if m.LateMinutes > v.EndMinute-v.StartMinute {
			return 0, RuleError{"دقایق تأخیر نمی‌تواند از طول جلسه بیشتر باشد."}
		}
		var name string
		var before Mark
		before.AccountID = m.AccountID
		e = tx.QueryRowContext(ctx, "SELECT status,late_minutes,note,student_name FROM attendance_marks WHERE center=$1 AND session_id::text=$2 AND account_id=$3", c, id, m.AccountID).Scan(&before.Status, &before.LateMinutes, &before.Note, &name)
		if e == sql.ErrNoRows {
			return 0, RuleError{"هنرجوی انتخاب‌شده در فهرست قطعی این جلسه نیست."}
		}
		if e != nil {
			return 0, e
		}
		if before != m {
			changes = append(changes, Change{Name: name, Before: before, After: m})
		}
		if _, e = tx.ExecContext(ctx, "UPDATE attendance_marks SET status=$4,late_minutes=$5,note=$6 WHERE center=$1 AND session_id::text=$2 AND account_id=$3", c, id, m.AccountID, m.Status, m.LateMinutes, m.Note); e != nil {
			return 0, e
		}
	}
	nextState, outcome := "draft", ""
	if cmd.Action == "finalize" {
		var unmarked, marked int
		if e = tx.QueryRowContext(ctx, "SELECT count(*) FILTER(WHERE status='unmarked'),count(*) FILTER(WHERE status<>'unmarked') FROM attendance_marks WHERE center=$1 AND session_id::text=$2", c, id).Scan(&unmarked, &marked); e != nil {
			return 0, e
		}
		if cmd.Outcome == "held" && unmarked > 0 {
			return 0, RuleError{"پیش از نهایی‌سازی، وضعیت تمام هنرجویان را ثبت کنید."}
		}
		if cmd.Outcome == "not_held" && marked > 0 {
			return 0, RuleError{"جلسهٔ برگزارنشده نباید حضور ثبت‌شده داشته باشد؛ ابتدا وضعیت‌ها را به ثبت‌نشده برگردانید."}
		}
		nextState, outcome = "finalized", cmd.Outcome
	}
	revision = v.Revision + 1
	if _, e = tx.ExecContext(ctx, "UPDATE attendance_registers SET revision=$3,state=$4,outcome=$5,updated_at=now() WHERE center=$1 AND session_id::text=$2", c, id, revision, nextState, outcome); e != nil {
		return 0, e
	}
	audit, _ := json.Marshal(changes)
	if _, e = tx.ExecContext(ctx, "INSERT INTO attendance_events(center,session_id,actor_id,action,reason,revision,changes) VALUES($1,$2,$3,$4,$5,$6,$7)", c, id, a.ID, cmd.Action, cmd.Reason, revision, string(audit)); e != nil {
		return 0, e
	}
	if _, e = tx.ExecContext(ctx, "INSERT INTO attendance_commands VALUES($1,$2,$3,$4,$5,$6)", c, id, a.ID, cmd.RequestID, hash[:], revision); e != nil {
		return 0, e
	}
	return revision, tx.Commit()
}
