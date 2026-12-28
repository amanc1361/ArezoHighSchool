package notifications

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"time"
)

func preview(c Config, title, center, tz string) map[string]string {
	loc, e := time.LoadLocation(tz)
	if e != nil {
		loc = time.UTC
	}
	now := time.Now().In(loc)
	return map[string]string{"title": render(c.Title, title, center, now), "body": render(c.Body, title, center, now), "sms": render(c.SMS, title, center, now), "dueAt": nextAllowed(now.Add(time.Duration(c.DelayMinutes)*time.Minute), c).Format(time.RFC3339), "timezone": tz}
}
func (s Store) Expand(ctx context.Context) error {
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return e
	}
	defer tx.Rollback()
	var id, c, k, title, center, tz string
	var raw []byte
	var created time.Time
	var revision int
	e = tx.QueryRowContext(ctx, `SELECT e.id,e.center,e.kind,e.config,e.created_at,e.rule_revision,k.title,c.title,c.timezone FROM notification_events e JOIN notification_catalog k ON k.kind=e.kind JOIN centers c ON c.slug=e.center WHERE NOT e.expanded AND ($1='' OR e.center=$1) ORDER BY e.created_at,e.id LIMIT 1 FOR UPDATE OF e SKIP LOCKED`, s.Center).Scan(&id, &c, &k, &raw, &created, &revision, &title, &center, &tz)
	if errors.Is(e, sql.ErrNoRows) {
		return nil
	}
	if e != nil {
		return e
	}
	var cfg Config
	if e = json.Unmarshal(raw, &cfg); e != nil {
		return e
	}
	// Resolve recipients from the immutable audience, never an arbitrary account ID.
	rows, e := tx.QueryContext(ctx, `SELECT account_id,audience,CASE WHEN audience='student' THEN account_id ELSE NULL END FROM notification_targets WHERE event_id=$1
 UNION SELECT g.guardian_id,'guardian',g.student_id FROM notification_targets t JOIN guardian_links g ON g.student_id=t.account_id AND g.center=$2 WHERE t.event_id=$1 AND t.audience='student'
 UNION SELECT DISTINCT account_id,'admin',NULL::bigint FROM effective_permissions WHERE center=$2 AND code='notifications.manage'`, id, c)
	if e != nil {
		return e
	}
	type recipient struct {
		id      int64
		aud     string
		subject sql.NullInt64
	}
	recipients := []recipient{}
	for rows.Next() {
		var r recipient
		if e = rows.Scan(&r.id, &r.aud, &r.subject); e != nil {
			rows.Close()
			return e
		}
		recipients = append(recipients, r)
	}
	e = rows.Err()
	rows.Close()
	if e != nil {
		return e
	}
	loc, e := time.LoadLocation(tz)
	if e != nil {
		return e
	}
	due := nextAllowed(created.In(loc).Add(time.Duration(cfg.DelayMinutes)*time.Minute), cfg)
	expires := created.Add(time.Duration(cfg.ExpireHours) * time.Hour)
	for _, r := range recipients {
		if !contains(cfg.Audiences, r.aud) {
			continue
		}
		var allowed bool
		if e = tx.QueryRowContext(ctx, "SELECT notification_recipient_allowed($1,$2,$3,$4)", id, r.id, r.aud, r.subject).Scan(&allowed); e != nil {
			return e
		}
		if !allowed {
			continue
		}
		for _, channel := range cfg.Channels {
			body := cfg.Body
			if channel == "sms" {
				body = cfg.SMS
			}
			state := "pending"
			if cfg.RequiresApproval {
				state = "awaiting_approval"
			}
			_, e = tx.ExecContext(ctx, `INSERT INTO notification_deliveries(event_id,account_id,audience,subject_id,channel,title,body,due_at,expires_at,state,requires_approval) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT DO NOTHING`, id, r.id, r.aud, r.subject, channel, render(cfg.Title, title, center, created.In(loc)), render(body, title, center, created.In(loc)), due, expires, state, cfg.RequiresApproval)
			if e != nil {
				return e
			}
		}
	}
	_, e = tx.ExecContext(ctx, "UPDATE notification_events SET expanded=true WHERE id=$1", id)
	if e != nil {
		return e
	}
	return tx.Commit()
}
func (s Store) Tick(ctx context.Context) error {
	// Avoid planning joined dispatch queries on idle polls. Never cache this
	// answer: new events, approvals and stale sends are checked every tick.
	var ready bool
	if e := s.DB.QueryRowContext(ctx, `SELECT
 EXISTS(SELECT FROM notification_events WHERE NOT expanded)
 OR EXISTS(SELECT FROM notification_deliveries
  WHERE state IN ('pending','awaiting_approval','sending') AND (
   state='awaiting_approval'
   OR (state='pending' AND (due_at<=now() OR expires_at<=now()))
   OR (state='sending' AND updated_at<now()-interval '10 minutes')
  ))`).Scan(&ready); e != nil {
		return e
	}
	if !ready {
		return nil
	}
	if e := s.Expand(ctx); e != nil {
		return e
	}
	return s.Dispatch(ctx)
}
func (s Store) Dispatch(ctx context.Context) error {
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return e
	}
	defer tx.Rollback()
	// Unapproved messages expire or become stale without ever entering dispatch.
	_, e = tx.ExecContext(ctx, `WITH cancelled AS (
 UPDATE notification_deliveries d SET state='cancelled',detail='مهلت یا نسخهٔ پیام در انتظار تأیید معتبر نیست.',updated_at=now()
 FROM notification_events e LEFT JOIN notification_rules r ON r.center=e.center AND r.kind=e.kind
 WHERE d.event_id=e.id AND d.state='awaiting_approval' AND ($1='' OR e.center=$1)
 AND (d.expires_at<=now() OR NOT notification_event_current(e.id) OR NOT COALESCE(r.revision=e.rule_revision AND (r.config->>'enabled')::boolean,false)) RETURNING d.id,d.state,d.detail)
 INSERT INTO notification_delivery_history(delivery_id,state,detail) SELECT id,state,detail FROM cancelled`, s.Center)
	if e != nil {
		return e
	}
	// A process lost after a provider call is uncertain, never blindly retried.
	_, e = tx.ExecContext(ctx, `WITH lost AS(UPDATE notification_deliveries SET state='uncertain',detail='نتیجهٔ ارسال پس از توقف پردازش مشخص نیست؛ بررسی دستی لازم است.',updated_at=now() WHERE state='sending' AND updated_at<now()-interval '10 minutes' RETURNING id,state,detail) INSERT INTO notification_delivery_history(delivery_id,state,detail) SELECT id,state,detail FROM lost`)
	if e != nil {
		return e
	}
	var id, event, channel, body, phone, tz, title, kind, audience, entity, subjectUser, offering, attempt, center, centerTitle, recipientName, subjectName string
	var cfgraw []byte
	var allowed, current, ruleCurrent, optedOut bool
	var attempts int
	var account int64
	var expires time.Time
	e = tx.QueryRowContext(ctx, `SELECT d.id,e.id,d.channel,d.body,COALESCE(a.mobile,''),d.attempts,d.expires_at,e.config,c.timezone,notification_recipient_allowed(e.id,d.account_id,d.audience,d.subject_id),notification_event_current(e.id),COALESCE(r.revision=e.rule_revision AND (r.config->>'enabled')::boolean,false),COALESCE((a.profile_settings->>(CASE d.channel WHEN 'sms' THEN 'notifySms' WHEN 'push' THEN 'notifyPush' ELSE 'notifyInApp' END))::boolean,true)=false,d.account_id,d.title,e.kind,d.audience,e.entity_id::text,COALESCE(sa.username,''),COALESCE((SELECT la.offering_id::text FROM learning_activities la WHERE la.center=e.center AND la.id=e.entity_id AND e.kind IN('activity.published','activity.cancelled','submission.received','grade.released')),''),COALESCE((SELECT ms.attempt_id::text FROM marking_sheets ms WHERE ms.center=e.center AND ms.id=e.entity_id),''),e.center,c.title,a.display_name,COALESCE(sa.display_name,'')
 FROM notification_deliveries d JOIN notification_events e ON e.id=d.event_id JOIN accounts a ON a.id=d.account_id LEFT JOIN accounts sa ON sa.id=d.subject_id JOIN centers c ON c.slug=e.center LEFT JOIN notification_rules r ON r.center=e.center AND r.kind=e.kind WHERE d.state='pending' AND (NOT d.requires_approval OR (d.approved_at IS NOT NULL AND d.approved_by IS NOT NULL)) AND (d.due_at<=now() OR d.expires_at<=now()) AND ($1='' OR e.center=$1) ORDER BY d.due_at,d.id LIMIT 1 FOR UPDATE OF d SKIP LOCKED`, s.Center).Scan(&id, &event, &channel, &body, &phone, &attempts, &expires, &cfgraw, &tz, &allowed, &current, &ruleCurrent, &optedOut, &account, &title, &kind, &audience, &entity, &subjectUser, &offering, &attempt, &center, &centerTitle, &recipientName, &subjectName)
	if errors.Is(e, sql.ErrNoRows) {
		return tx.Commit()
	}
	if e != nil {
		return e
	}
	var cfg Config
	if e = json.Unmarshal(cfgraw, &cfg); e != nil {
		return e
	}
	finish := func(state, detail string) error {
		_, err := tx.ExecContext(ctx, "UPDATE notification_deliveries SET state=$2,detail=$3,updated_at=now() WHERE id=$1", id, state, detail)
		if err != nil {
			return err
		}
		_, err = tx.ExecContext(ctx, "INSERT INTO notification_delivery_history(delivery_id,state,detail) VALUES($1,$2,$3)", id, state, detail)
		if err != nil {
			return err
		}
		return tx.Commit()
	}
	if optedOut {
		return finish("cancelled", "مخاطب دریافت این نوع اعلان را در تنظیمات پروفایل خاموش کرده است.")
	}
	if !allowed || !current || !ruleCurrent || time.Now().After(expires) {
		return finish("cancelled", "دسترسی، نسخهٔ رویداد/قاعده یا مهلت ارسال معتبر نیست.")
	}
	loc, e := time.LoadLocation(tz)
	if e != nil {
		return e
	}
	now := time.Now().In(loc)
	next := nextAllowed(now, cfg)
	if next.After(now) {
		_, e = tx.ExecContext(ctx, "UPDATE notification_deliveries SET due_at=$2 WHERE id=$1", id, next)
		if e != nil {
			return e
		}
		return tx.Commit()
	}
	if channel == "inapp" {
		return finish("available", "در صندوق اعلان مخاطب قرار گرفت.")
	}
	if channel == "push" {
		_, e = tx.ExecContext(ctx, "UPDATE notification_deliveries SET state='sending',attempts=attempts+1,updated_at=now() WHERE id=$1", id)
		if e != nil {
			return e
		}
		if e = tx.Commit(); e != nil {
			return e
		}
		state, detail := s.sendPush(ctx, center, account, pushPayload{
			Title: title, Body: body, Tag: id,
			URL: sourceURL(center, kind, audience, entity, subjectUser, offering, attempt),
		})
		finishCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
		defer cancel()
		tx, e = s.DB.BeginTx(finishCtx, nil)
		if e != nil {
			return e
		}
		defer tx.Rollback()
		due := time.Now().Add(time.Duration((attempts+1)*(attempts+1)) * time.Minute)
		if state == "failed" && attempts+1 < cfg.MaxAttempts && due.Before(expires) {
			state = "pending"
			detail = "ارسال اعلان مرورگر ناموفق بود؛ تلاش مجدد زمان‌بندی شد."
		}
		_, e = tx.ExecContext(finishCtx, "UPDATE notification_deliveries SET state=$2,detail=$3,due_at=$4,updated_at=now() WHERE id=$1 AND state='sending'", id, state, detail, due)
		if e != nil {
			return e
		}
		_, e = tx.ExecContext(finishCtx, "INSERT INTO notification_delivery_history(delivery_id,state,detail) VALUES($1,$2,$3)", id, state, detail)
		if e != nil {
			return e
		}
		return tx.Commit()
	}
	if phone == "" {
		return finish("blocked", "مخاطب شمارهٔ همراه ثبت‌شده ندارد.")
	}
	if s.Sender == nil {
		return finish("blocked", "سرویس ارسال پیامک متصل نیست.")
	}
	_, e = tx.ExecContext(ctx, "UPDATE notification_deliveries SET state='sending',attempts=attempts+1,updated_at=now() WHERE id=$1", id)
	if e != nil {
		return e
	}
	if e = tx.Commit(); e != nil {
		return e
	}
	state, providerID, providerDetail := s.Sender.SendNotification(ctx, phone, body, kind, map[string]string{
		"event": title, "center": centerTitle, "date": now.Format("2006-01-02 15:04"),
		"recipient": recipientName, "subject": subjectName, "title": title, "body": body,
	})
	if !contains([]string{"accepted", "simulated", "failed", "uncertain", "blocked"}, state) {
		state = "uncertain"
	}
	// Finish with a fresh context so client/worker cancellation cannot erase a known acknowledgement.
	finishCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
	defer cancel()
	tx, e = s.DB.BeginTx(finishCtx, nil)
	if e != nil {
		return e
	}
	defer tx.Rollback()
	detail := map[string]string{"accepted": "ارائه‌دهنده پیامک را پذیرفت؛ تحویل به گوشی تأیید نشده است.", "simulated": "ارسال شبیه‌سازی شد؛ پیامک واقعی ارسال نشد.", "failed": "ارائه‌دهنده درخواست را رد کرد.", "uncertain": "نتیجهٔ درخواست نامشخص است؛ پیش از ارسال مجدد بررسی کنید.", "blocked": "سرویس پیامک غیرفعال یا فاقد تنظیمات معتبر است."}[state]
	if providerDetail != "" {
		detail += " " + providerDetail
	}
	due := time.Now().Add(time.Duration((attempts+1)*(attempts+1)) * time.Minute)
	if state == "failed" && attempts+1 < cfg.MaxAttempts && due.Before(expires) {
		state = "pending"
		detail = "رد قطعی سرویس؛ تلاش مجدد زمان‌بندی شد."
	}
	_, e = tx.ExecContext(finishCtx, "UPDATE notification_deliveries SET state=$2,provider_id=$3,detail=$4,due_at=$5,updated_at=now() WHERE id=$1 AND state='sending'", id, state, providerID, detail, due)
	if e != nil {
		return e
	}
	_, e = tx.ExecContext(finishCtx, "INSERT INTO notification_delivery_history(delivery_id,state,detail) VALUES($1,$2,$3)", id, state, detail)
	if e != nil {
		return e
	}
	return tx.Commit()
}
