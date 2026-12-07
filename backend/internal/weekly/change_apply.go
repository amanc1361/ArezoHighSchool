package weekly

import (
	"arezo/internal/access"
	"arezo/internal/calendar"
	"arezo/internal/sessions"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"time"
)

func changeAllowed(state changeState, v ChangeInput) error {
	s := state.Source
	if s.State != v.ExpectedState || s.AttendanceRevision != v.AttendanceRevision {
		return Conflict
	}
	allowed := v.Action == "cancel" && s.CanCancel || v.Action == "reschedule" && s.CanReschedule || v.Action == "makeup" && s.CanMakeup
	if !allowed {
		return RuleError{"این عملیات برای وضعیت فعلی جلسه مجاز نیست؛ سابقه و جلسهٔ جایگزین را بررسی کنید."}
	}
	return nil
}
func checkChange(ctx context.Context, tx *sql.Tx, c string, state changeState, v ChangeInput) (sessions.Report, error) {
	out := sessions.Report{Blockers: []sessions.Issue{}, Warnings: []sessions.Issue{}, Timezone: state.Source.Timezone, CheckedAt: time.Now().UTC().Format(time.RFC3339)}
	if e := changeAllowed(state, v); e != nil {
		return out, e
	}
	if v.Action == "cancel" {
		out.Feasible = true
		return out, nil
	}
	end := v.StartMinute + state.Source.EndMinute - state.Source.StartMinute
	if end > 1440 {
		return out, RuleError{"پایان جلسه از نیمه‌شب عبور می‌کند؛ ساعت آغاز دیگری انتخاب کنید."}
	}
	var class string
	if e := tx.QueryRowContext(ctx, "SELECT class_id FROM education_offerings WHERE center=$1 AND id::text=$2 AND year_id::text=$3", c, state.OfferingID, state.YearID).Scan(&class); e != nil {
		return out, e
	}
	if class != state.ClassID {
		return out, RuleError{"کلاس ارائه نسبت به جلسهٔ اصلی تغییر کرده است؛ ابتدا مرجع آموزشی را بررسی کنید."}
	}
	if len(state.Teachers) == 0 {
		return out, RuleError{"دبیران ثابت این جلسه در سابقه پیدا نشدند."}
	}
	input := sessions.Input{YearID: state.YearID, OfferingID: state.OfferingID, SpaceID: v.SpaceID, Date: v.Date, StartMinute: v.StartMinute, EndMinute: end, LessonKind: state.Kind, InstructorIDs: state.Teachers, Enabled: true}
	out, e := sessions.InspectDated(ctx, tx, c, input, sessions.DatedWindow{TeachingMinutes: state.Source.TeachingMinutes, ExcludePublishedSessionID: state.Source.ID, FrozenStudents: &state.Students})
	if e != nil {
		if errors.Is(e, sessions.Invalid) || errors.Is(e, sessions.Missing) {
			return out, RuleError{"فضا یا مرجع آموزشی معتبر نیست؛ انتخاب‌ها را بازخوانی و دوباره بررسی کنید."}
		}
		return out, e
	}
	if out.Timezone != state.Source.Timezone {
		return out, RuleError{"منطقهٔ زمانی مرکز نسبت به نسخهٔ اصلی تغییر کرده است؛ تغییر این جلسه نیازمند بازبینی مستقل برنامه است."}
	}
	start, se := calendar.LocalInstant(v.Date, v.StartMinute, out.Timezone)
	if se != nil || !start.After(time.Now()) {
		out.Blockers = append(out.Blockers, sessions.Issue{Code: "date.future", Message: "زمان جدید باید در آینده و در منطقهٔ زمانی مرکز معتبر باشد."})
	}
	if v.Action == "reschedule" && v.Date == state.Source.Date && v.StartMinute == state.Source.StartMinute && v.SpaceID == state.Source.SpaceID {
		out.Blockers = append(out.Blockers, sessions.Issue{Code: "change.empty", Message: "تاریخ، ساعت و فضا تغییری نکرده‌اند."})
	}
	out.Feasible = len(out.Blockers) == 0
	return out, nil
}
func (s Postgres) ChangeCheck(ctx context.Context, h []byte, c, id string, v ChangeInput) (sessions.Report, error) {
	tx, e := s.DB.BeginTx(ctx, &sql.TxOptions{Isolation: sql.LevelRepeatableRead})
	if e != nil {
		return sessions.Report{}, e
	}
	defer tx.Rollback()
	if _, e = access.Require(ctx, tx, h, c, "calendar.changes.manage"); e != nil {
		return sessions.Report{}, e
	}
	state, e := loadChange(ctx, tx, c, id, true)
	if e != nil {
		return sessions.Report{}, e
	}
	return checkChange(ctx, tx, c, state, v)
}
func (s Postgres) ChangeApply(ctx context.Context, h []byte, c, id string, cmd ChangeCommand) (out SessionChange, result error) {
	defer func() { result = publicationError(result) }()
	if e := authorizePublish(ctx, s.DB, h, c, "calendar.changes.manage"); e != nil {
		return out, e
	}
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	if _, e = tx.ExecContext(ctx, "SELECT pg_advisory_xact_lock(hashtext($1))", c+":calendar:publication"); e != nil {
		return out, e
	}
	if _, e = tx.ExecContext(ctx, "SELECT pg_advisory_xact_lock(hashtext($1))", c+":attendance:"+id); e != nil {
		return out, e
	}
	if _, e = tx.ExecContext(ctx, publicationSourceLocks); e != nil {
		return out, e
	}
	actor, e := access.Require(ctx, tx, h, c, "calendar.changes.manage")
	if e != nil {
		return out, e
	}
	raw, _ := json.Marshal(struct {
		ID      string
		Command ChangeCommand
	}{id, cmd})
	hash := sha256.Sum256(raw)
	var prior string
	var fingerprint []byte
	e = tx.QueryRowContext(ctx, "SELECT change_id,fingerprint FROM calendar_change_commands WHERE center=$1 AND actor_id=$2 AND request_id=$3", c, actor.ID, cmd.RequestID).Scan(&prior, &fingerprint)
	if e == nil {
		if string(hash[:]) != string(fingerprint) {
			return out, Conflict
		}
		return changeByID(ctx, tx, c, prior)
	}
	if e != sql.ErrNoRows {
		return out, e
	}
	var locked string
	if e = tx.QueryRowContext(ctx, "SELECT id FROM calendar_published_sessions WHERE center=$1 AND id::text=$2 FOR UPDATE", c, id).Scan(&locked); e == sql.ErrNoRows {
		return out, Missing
	} else if e != nil {
		return out, e
	}
	state, e := loadChange(ctx, tx, c, id, true)
	if e != nil {
		return out, e
	}
	report, e := checkChange(ctx, tx, c, state, cmd.ChangeInput)
	if e != nil {
		return out, e
	}
	if !report.Feasible {
		return out, RuleError{"ثبت انجام نشد؛ اطلاعات یا منابع تغییر کرده‌اند. بررسی تداخل را دوباره اجرا کنید."}
	}
	if cmd.Action == "cancel" || cmd.Action == "reschedule" {
		updated, err := tx.ExecContext(ctx, "UPDATE calendar_published_sessions SET state='cancelled' WHERE center=$1 AND id::text=$2 AND state='scheduled' AND starts_at>clock_timestamp()", c, id)
		if err != nil {
			return out, err
		}
		affected, err := updated.RowsAffected()
		if err != nil {
			return out, err
		}
		if affected != 1 {
			return out, RuleError{"جلسه شروع شده یا تغییر کرده است؛ لغو انجام نشد."}
		}
		if _, e = tx.ExecContext(ctx, "UPDATE calendar_reservations SET released_at=now() WHERE center=$1 AND session_id::text=$2 AND released_at IS NULL", c, id); e != nil {
			return out, e
		}
	}
	replacement := ""
	if cmd.Action != "cancel" {
		replacement, _, e = createReplacement(ctx, tx, c, state, cmd, actor.ID)
		if e != nil {
			return out, e
		}
	}
	e = tx.QueryRowContext(ctx, "INSERT INTO calendar_session_changes(center,source_id,replacement_id,action,reason,actor_id) VALUES($1,$2,NULLIF($3,'')::uuid,$4,$5,$6) RETURNING id", c, id, replacement, cmd.Action, cmd.Reason, actor.ID).Scan(&out.ID)
	if e != nil {
		return out, e
	}
	if _, e = tx.ExecContext(ctx, "INSERT INTO calendar_change_commands VALUES($1,$2,$3,$4,$5)", c, actor.ID, cmd.RequestID, hash[:], out.ID); e != nil {
		return out, e
	}
	out, e = changeByID(ctx, tx, c, out.ID)
	if e != nil {
		return out, e
	}
	return out, tx.Commit()
}
func changeByID(ctx context.Context, tx *sql.Tx, c, id string) (SessionChange, error) {
	out := SessionChange{}
	var at time.Time
	e := tx.QueryRowContext(ctx, `SELECT ch.id,ch.source_id,COALESCE(ch.replacement_id::text,''),COALESCE(s.publication_id::text,''),ch.action,ch.reason,a.display_name,ch.created_at FROM calendar_session_changes ch JOIN accounts a ON a.id=ch.actor_id LEFT JOIN calendar_published_sessions s ON s.center=ch.center AND s.id=ch.replacement_id WHERE ch.center=$1 AND ch.id::text=$2`, c, id).Scan(&out.ID, &out.SourceID, &out.ReplacementID, &out.PublicationID, &out.Action, &out.Reason, &out.Actor, &at)
	out.CreatedAt = at.Format(time.RFC3339)
	return out, e
}
func createReplacement(ctx context.Context, tx *sql.Tx, c string, state changeState, cmd ChangeCommand, actor int64) (id, pub string, err error) {
	row := state.Source.Snapshot
	row.Date = cmd.Date
	row.StartMinute = cmd.StartMinute
	row.EndMinute = cmd.StartMinute + state.Source.EndMinute - state.Source.StartMinute
	row.Status = "ready"
	row.SkipReason = ""
	row.Blockers = []sessions.Issue{}
	row.Warnings = []sessions.Issue{}
	row.Participants = len(state.Students)
	if err = tx.QueryRowContext(ctx, "SELECT title FROM education_spaces WHERE center=$1 AND id::text=$2", c, cmd.SpaceID).Scan(&row.SpaceTitle); err != nil {
		return
	}
	snapshot, _ := json.Marshal(row)
	plan, _ := json.Marshal(state.Plan)
	title := "اصلاح جلسه · " + row.OfferingTitle
	if cmd.Action == "makeup" {
		title = "جلسهٔ جبرانی · " + row.OfferingTitle
	}
	err = tx.QueryRowContext(ctx, `INSERT INTO calendar_publications(center,plan_id,year_id,title,plan_revision,plan_snapshot,starts_on,ends_on,timezone,actor_id,reason) SELECT center,plan_id,year_id,$3,plan_revision,$4,$5,$5,timezone,$6,$7 FROM calendar_publications WHERE center=$1 AND id::text=$2 RETURNING id`, c, state.Source.PublicationID, title, string(plan), cmd.Date, actor, cmd.Reason).Scan(&pub)
	if err != nil {
		return
	}
	starts, e := calendar.LocalInstant(row.Date, row.StartMinute, state.Source.Timezone)
	if e != nil {
		err = e
		return
	}
	ends, e := calendar.LocalInstant(row.Date, row.EndMinute, state.Source.Timezone)
	if e != nil {
		err = e
		return
	}
	if !starts.After(time.Now()) {
		err = RuleError{"زمان آغاز جدید گذشته است؛ ثبت انجام نشد."}
		return
	}
	err = tx.QueryRowContext(ctx, `INSERT INTO calendar_published_sessions(center,publication_id,year_id,entry_id,offering_id,class_id,space_id,session_date,start_minute,end_minute,teaching_minutes,starts_at,ends_at,lesson_kind,snapshot) VALUES($1,$2,$3,gen_random_uuid(),$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id`, c, pub, state.YearID, state.OfferingID, state.ClassID, cmd.SpaceID, row.Date, row.StartMinute, row.EndMinute, row.TeachingMinutes, starts, ends, state.Kind, string(snapshot)).Scan(&id)
	if err != nil {
		return
	}
	reserve := func(kind, key string) error {
		_, e := tx.ExecContext(ctx, "INSERT INTO calendar_reservations(center,session_id,kind,resource_key,starts_at,ends_at) VALUES($1,$2,$3,$4,$5,$6)", c, id, kind, key, starts, ends)
		return e
	}
	if err = reserve("class", state.ClassID); err != nil {
		return
	}
	if err = reserve("space", cmd.SpaceID); err != nil {
		return
	}
	for i, teacher := range state.Teachers {
		if _, err = tx.ExecContext(ctx, "INSERT INTO calendar_published_instructors VALUES($1,$2,$3,$4,$5)", c, id, state.YearID, teacher, state.Accounts[i]); err != nil {
			return
		}
		if err = reserve("instructor", fmt.Sprint(state.Accounts[i])); err != nil {
			return
		}
	}
	for _, account := range state.Students {
		if _, err = tx.ExecContext(ctx, "INSERT INTO calendar_published_students VALUES($1,$2,$3)", c, id, account); err != nil {
			return
		}
		if err = reserve("student", fmt.Sprint(account)); err != nil {
			return
		}
	}
	_, err = tx.ExecContext(ctx, "INSERT INTO calendar_publication_events(center,publication_id,actor_id,action,reason,revision) VALUES($1,$2,$3,'publish',$4,1)", c, pub, actor, cmd.Reason)
	return
}
