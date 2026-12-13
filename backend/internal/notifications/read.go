package notifications

import (
	"context"
	"database/sql"
	"encoding/json"
	"net/url"
	"strings"
	"time"
)

type Page struct {
	Items []Delivery `json:"items"`
	Total int        `json:"total"`
	Page  int        `json:"page"`
}

func (s Store) List(ctx context.Context, h []byte, c string, admin bool, page int, kind, state, channel string) (Page, error) {
	out := Page{Items: []Delivery{}, Page: page}
	if page < 1 || page > 10000 {
		return out, Invalid
	}
	var tx *sql.Tx
	var e error
	var account int64
	if admin {
		tx, _, e = s.admin(ctx, h, c)
	} else {
		tx, e = s.DB.BeginTx(ctx, nil)
		if e == nil {
			account, e = currentActor(ctx, tx, h, c)
		}
	}
	if tx != nil {
		defer tx.Rollback()
	}
	if e != nil {
		return out, e
	}
	where := `e.center=$1 AND ($2::boolean OR (d.account_id=$3 AND d.channel='inapp' AND d.state='available' AND notification_recipient_allowed(e.id,d.account_id,d.audience,d.subject_id) AND notification_event_current(e.id))) AND ($4='' OR e.kind=$4) AND ($5='' OR d.state=$5 OR (NOT $2 AND $5='unread' AND d.read_at IS NULL) OR ($2 AND $5='attention' AND d.state IN ('blocked','failed','uncertain'))) AND ($6='' OR d.channel=$6)`
	args := []any{c, admin, account, kind, state, channel}
	if e = tx.QueryRowContext(ctx, "SELECT count(*) FROM notification_deliveries d JOIN notification_events e ON e.id=d.event_id WHERE "+where, args...).Scan(&out.Total); e != nil {
		return out, e
	}
	rows, e := tx.QueryContext(ctx, `SELECT d.id,e.kind,k.title,d.channel,d.state,d.title,d.body,d.audience,d.due_at,d.updated_at,d.attempts,d.read_at IS NOT NULL,d.detail,d.provider_id,CASE WHEN $2 THEN a.display_name ELSE '' END,CASE WHEN $2 OR d.audience='guardian' THEN COALESCE(sa.display_name,'') ELSE '' END,e.entity_id::text,COALESCE(sa.username,''),COALESCE((SELECT la.offering_id::text FROM learning_activities la WHERE la.center=e.center AND la.id=e.entity_id AND e.kind IN('activity.published','activity.cancelled','submission.received','grade.released')),''),COALESCE((SELECT ms.attempt_id::text FROM marking_sheets ms WHERE ms.center=e.center AND ms.id=e.entity_id),'') FROM notification_deliveries d JOIN accounts a ON a.id=d.account_id LEFT JOIN accounts sa ON sa.id=d.subject_id JOIN notification_events e ON e.id=d.event_id JOIN notification_catalog k ON k.kind=e.kind WHERE `+where+` ORDER BY d.updated_at DESC,d.id LIMIT 30 OFFSET $7`, append(args, (page-1)*30)...)
	if e != nil {
		return out, e
	}
	defer rows.Close()
	for rows.Next() {
		var v Delivery
		var entity, subjectUser, offering, attempt string
		if e = rows.Scan(&v.ID, &v.Kind, &v.EventTitle, &v.Channel, &v.State, &v.Title, &v.Body, &v.Audience, &v.DueAt, &v.UpdatedAt, &v.Attempts, &v.Read, &v.Detail, &v.ProviderID, &v.Recipient, &v.Subject, &entity, &subjectUser, &offering, &attempt); e != nil {
			return out, e
		}
		v.SourceURL = sourceURL(c, v.Kind, v.Audience, entity, subjectUser, offering, attempt)
		out.Items = append(out.Items, v)
	}
	return out, rows.Err()
}
func (s Store) Read(ctx context.Context, h []byte, c, id string) error {
	if !uuid.MatchString(id) {
		return Invalid
	}
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return e
	}
	defer tx.Rollback()
	account, e := currentActor(ctx, tx, h, c)
	if e != nil {
		return e
	}
	res, e := tx.ExecContext(ctx, `UPDATE notification_deliveries d SET read_at=COALESCE(read_at,now()) FROM notification_events e WHERE e.id=d.event_id AND e.center=$1 AND d.id=$2 AND d.account_id=$3 AND d.channel='inapp' AND d.state='available' AND notification_recipient_allowed(e.id,d.account_id,d.audience,d.subject_id) AND notification_event_current(e.id)`, c, id, account)
	if e != nil {
		return e
	}
	n, _ := res.RowsAffected()
	if n != 1 {
		return Invalid
	}
	return tx.Commit()
}
func (s Store) History(ctx context.Context, h []byte, c, kind string) ([]map[string]any, error) {
	tx, _, e := s.admin(ctx, h, c)
	if e != nil {
		return nil, e
	}
	defer tx.Rollback()
	rows, e := tx.QueryContext(ctx, `SELECT revision,config,created_at,a.display_name FROM notification_rule_history r JOIN accounts a ON a.id=r.actor_id WHERE center=$1 AND kind=$2 ORDER BY revision DESC LIMIT 20`, c, kind)
	if e != nil {
		return nil, e
	}
	defer rows.Close()
	out := []map[string]any{}
	for rows.Next() {
		var revision int
		var raw []byte
		var date time.Time
		var name string
		if e = rows.Scan(&revision, &raw, &date, &name); e != nil {
			return nil, e
		}
		var cfg Config
		if e = json.Unmarshal(raw, &cfg); e != nil {
			return nil, e
		}
		out = append(out, map[string]any{"revision": revision, "config": cfg, "createdAt": date, "actor": name})
	}
	return out, rows.Err()
}

type Action struct {
	RequestID        string    `json:"requestId"`
	Action           string    `json:"action"`
	Reason           string    `json:"reason"`
	ExpectedAt       time.Time `json:"expectedAt"`
	ConfirmUncertain bool      `json:"confirmUncertain"`
}

func (s Store) Action(ctx context.Context, h []byte, c, id string, p Action) error {
	if !uuid.MatchString(id) || !uuid.MatchString(p.RequestID) || len(p.Reason) < 3 || len(p.Reason) > 500 || !contains([]string{"retry", "cancel"}, p.Action) {
		return Invalid
	}
	tx, a, e := s.admin(ctx, h, c)
	if e != nil {
		return e
	}
	defer tx.Rollback()
	var state, event string
	var updated time.Time
	e = tx.QueryRowContext(ctx, `SELECT d.state,d.updated_at,e.id FROM notification_deliveries d JOIN notification_events e ON e.id=d.event_id WHERE e.center=$1 AND d.id=$2 FOR UPDATE OF d`, c, id).Scan(&state, &updated, &event)
	if e != nil {
		return Invalid
	}
	var same bool
	e = tx.QueryRowContext(ctx, "SELECT delivery_id=$4::uuid AND action=$5 AND reason=$6 FROM notification_admin_commands WHERE center=$1 AND actor_id=$2 AND request_id=$3", c, a.ID, p.RequestID, id, p.Action, p.Reason).Scan(&same)
	if e == nil {
		if same {
			return nil
		}
		return Conflict
	}
	if e != sql.ErrNoRows {
		return e
	}
	if !updated.Equal(p.ExpectedAt) {
		return Conflict
	}
	next := "cancelled"
	if p.Action == "retry" {
		if !contains([]string{"blocked", "failed", "uncertain"}, state) || (state == "uncertain" && !p.ConfirmUncertain) {
			return Invalid
		}
		next = "pending"
	} else if state != "pending" {
		return Invalid
	}
	_, e = tx.ExecContext(ctx, `UPDATE notification_deliveries SET state=$2,due_at=now(),detail=$3,attempts=CASE WHEN $2='pending' THEN 0 ELSE attempts END,updated_at=now() WHERE id=$1`, id, next, "فرمان مدیر: "+p.Reason)
	if e != nil {
		return e
	}
	_, e = tx.ExecContext(ctx, "INSERT INTO notification_admin_commands(center,actor_id,request_id,delivery_id,action,reason) VALUES($1,$2,$3,$4,$5,$6)", c, a.ID, p.RequestID, id, p.Action, p.Reason)
	if e != nil {
		return e
	}
	_, e = tx.ExecContext(ctx, "INSERT INTO notification_delivery_history(delivery_id,state,detail) VALUES($1,$2,$3)", id, next, "فرمان مدیر: "+p.Reason)
	if e != nil {
		return e
	}
	return tx.Commit()
}

// Links are derived from authorized source identifiers; templates cannot inject URLs.
func sourceURL(c, kind, aud, entity, user, offering, attempt string) string {
	base := "/workspace/" + url.PathEscape(c)
	if strings.HasPrefix(kind, "tuition.") {
		return base + "/tuition?enrollment=" + url.QueryEscape(entity)
	}
	if strings.HasPrefix(kind, "task.") {
		return base + "/tasks?task=" + url.QueryEscape(entity)
	}
	if aud == "guardian" && user != "" {
		path := base + "/family/" + url.PathEscape(user)
		if strings.HasPrefix(kind, "attendance.") {
			path += "/reports"
		}
		return path
	}
	staff := aud == "teacher" || aud == "admin"
	if strings.HasPrefix(kind, "attendance.") || strings.HasPrefix(kind, "session.") {
		if staff {
			return base + "/attendance/" + entity
		}
		return base + "/reports"
	}
	if offering != "" {
		path := base + "/classroom/" + offering + "/activities/" + entity
		if !staff {
			path += "/work"
		}
		return path
	}
	if kind == "exam.result" && attempt != "" && !staff {
		return base + "/attempts/" + attempt + "/result"
	}
	if kind == "exam.submitted" && !staff {
		return base + "/attempts/" + entity
	}
	if strings.HasPrefix(kind, "exam.") {
		return base + "/exams"
	}
	if kind == "enrollment.changed" && staff {
		return base + "/enrollment/" + entity
	}
	return base + "/reports"
}
