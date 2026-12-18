package notifications

import (
	"arezo/internal/access"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"sort"
	"strings"
	"time"
	"unicode/utf8"
)

type ApprovalItem struct {
	ID         string    `json:"id"`
	Title      string    `json:"title"`
	Kind       string    `json:"kind"`
	CreatedAt  time.Time `json:"createdAt"`
	Recipients int       `json:"recipients"`
	Deliveries int       `json:"deliveries"`
}
type ApprovalPage struct {
	Items    []ApprovalItem `json:"items"`
	Total    int            `json:"total"`
	Page     int            `json:"page"`
	PageSize int            `json:"pageSize"`
}
type ApprovalRecipient struct {
	ID        string    `json:"id"`
	AccountID int64     `json:"accountId"`
	SubjectID int64     `json:"subjectId"`
	Name      string    `json:"name"`
	Subject   string    `json:"subject"`
	Audience  string    `json:"audience"`
	Channel   string    `json:"channel"`
	Title     string    `json:"title"`
	Body      string    `json:"body"`
	UpdatedAt time.Time `json:"updatedAt"`
	ExpiresAt time.Time `json:"expiresAt"`
}
type ApprovalDetail struct {
	ID    string              `json:"id"`
	Token string              `json:"token"`
	Items []ApprovalRecipient `json:"items"`
}
type ApprovalDecision struct {
	RequestID   string   `json:"requestId"`
	Token       string   `json:"token"`
	Action      string   `json:"action"`
	SelectedIDs []string `json:"selectedIds"`
	Reason      string   `json:"reason"`
}

func (s Store) approver(ctx context.Context, h []byte, c string, snapshot bool) (*sql.Tx, access.Actor, error) {
	var options *sql.TxOptions
	if snapshot {
		options = &sql.TxOptions{Isolation: sql.LevelRepeatableRead}
	}
	tx, e := s.DB.BeginTx(ctx, options)
	if e != nil {
		return nil, access.Actor{}, e
	}
	a, e := access.Require(ctx, tx, h, c, "notifications.approve")
	if e != nil {
		tx.Rollback()
	}
	return tx, a, e
}
func (s Store) Approvals(ctx context.Context, h []byte, c string, page int) (ApprovalPage, error) {
	out := ApprovalPage{Items: []ApprovalItem{}, Page: page, PageSize: 20}
	if page < 1 || page > 10000 {
		return out, Invalid
	}
	tx, _, e := s.approver(ctx, h, c, true)
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	const pending = ` FROM notification_events e WHERE e.center=$1 AND EXISTS(SELECT FROM notification_deliveries d WHERE d.event_id=e.id AND d.state='awaiting_approval')`
	if e = tx.QueryRowContext(ctx, "SELECT count(*)"+pending, c).Scan(&out.Total); e != nil {
		return out, e
	}
	last := (out.Total + out.PageSize - 1) / out.PageSize
	if last < 1 {
		last = 1
	}
	if page > last {
		page = last
		out.Page = page
	}
	rows, e := tx.QueryContext(ctx, `SELECT e.id,k.title,e.kind,e.created_at,
 (SELECT count(DISTINCT account_id) FROM notification_deliveries WHERE event_id=e.id AND state='awaiting_approval'),
 (SELECT count(*) FROM notification_deliveries WHERE event_id=e.id AND state='awaiting_approval')
 FROM notification_events e JOIN notification_catalog k ON k.kind=e.kind WHERE e.center=$1 AND EXISTS(SELECT FROM notification_deliveries d WHERE d.event_id=e.id AND d.state='awaiting_approval') ORDER BY e.created_at,e.id LIMIT 20 OFFSET $2`, c, (page-1)*20)
	if e != nil {
		return out, e
	}
	defer rows.Close()
	for rows.Next() {
		var v ApprovalItem
		if e = rows.Scan(&v.ID, &v.Title, &v.Kind, &v.CreatedAt, &v.Recipients, &v.Deliveries); e != nil {
			return out, e
		}
		out.Items = append(out.Items, v)
	}
	return out, rows.Err()
}
func approvalDetail(ctx context.Context, tx *sql.Tx, c, id string, lock bool) (ApprovalDetail, error) {
	out := ApprovalDetail{ID: id, Items: []ApprovalRecipient{}}
	query := `SELECT d.id,d.account_id,COALESCE(d.subject_id,0),a.display_name,COALESCE(sa.display_name,''),d.audience,d.channel,d.title,d.body,d.updated_at,d.expires_at FROM notification_deliveries d JOIN notification_events e ON e.id=d.event_id JOIN accounts a ON a.id=d.account_id LEFT JOIN accounts sa ON sa.id=d.subject_id WHERE e.center=$1 AND e.id::text=$2 AND d.state='awaiting_approval' ORDER BY d.id`
	if lock {
		query += " FOR UPDATE OF d"
	}
	rows, e := tx.QueryContext(ctx, query, c, id)
	if e != nil {
		return out, e
	}
	defer rows.Close()
	for rows.Next() {
		var v ApprovalRecipient
		if e = rows.Scan(&v.ID, &v.AccountID, &v.SubjectID, &v.Name, &v.Subject, &v.Audience, &v.Channel, &v.Title, &v.Body, &v.UpdatedAt, &v.ExpiresAt); e != nil {
			return out, e
		}
		out.Items = append(out.Items, v)
	}
	if e = rows.Err(); e != nil {
		return out, e
	}
	raw, _ := json.Marshal(out.Items)
	digest := sha256.Sum256(raw)
	out.Token = hex.EncodeToString(digest[:])
	return out, nil
}
func (s Store) Approval(ctx context.Context, h []byte, c, id string) (ApprovalDetail, error) {
	if !uuid.MatchString(id) {
		return ApprovalDetail{}, Invalid
	}
	tx, _, e := s.approver(ctx, h, c, true)
	if e != nil {
		return ApprovalDetail{}, e
	}
	defer tx.Rollback()
	return approvalDetail(ctx, tx, c, id, false)
}
func (s Store) DecideApproval(ctx context.Context, h []byte, c, id string, p ApprovalDecision) error {
	p.Reason = strings.TrimSpace(p.Reason)
	reasonLength := utf8.RuneCountInString(p.Reason)
	if !uuid.MatchString(id) || !uuid.MatchString(p.RequestID) || len(p.Token) != 64 || !contains([]string{"approve", "delete"}, p.Action) || len(p.SelectedIDs) > 10000 || reasonLength < 3 || reasonLength > 500 {
		return Invalid
	}
	if p.SelectedIDs == nil {
		p.SelectedIDs = []string{}
	}
	sort.Strings(p.SelectedIDs)
	selected := map[string]bool{}
	for _, key := range p.SelectedIDs {
		if !uuid.MatchString(key) || selected[key] {
			return Invalid
		}
		selected[key] = true
	}
	if p.Action == "approve" && len(selected) == 0 {
		return Invalid
	}
	tx, a, e := s.approver(ctx, h, c, false)
	if e != nil {
		return e
	}
	defer tx.Rollback()
	if _, e = tx.ExecContext(ctx, "SELECT pg_advisory_xact_lock(hashtext($1))", c+":approval:"+p.RequestID); e != nil {
		return e
	}
	raw, _ := json.Marshal(struct {
		ID       string
		Decision ApprovalDecision
	}{id, p})
	fingerprint := sha256.Sum256(raw)
	var previous []byte
	e = tx.QueryRowContext(ctx, "SELECT fingerprint FROM notification_approval_commands WHERE center=$1 AND actor_id=$2 AND request_id=$3", c, a.ID, p.RequestID).Scan(&previous)
	if e == nil {
		if string(previous) != string(fingerprint[:]) {
			return Conflict
		}
		return nil
	}
	if !errors.Is(e, sql.ErrNoRows) {
		return e
	}
	var current bool
	e = tx.QueryRowContext(ctx, `SELECT notification_event_current(e.id) AND COALESCE(r.revision=e.rule_revision AND (r.config->>'enabled')::boolean,false) FROM notification_events e LEFT JOIN notification_rules r ON r.center=e.center AND r.kind=e.kind WHERE e.center=$1 AND e.id::text=$2 FOR UPDATE OF e`, c, id).Scan(&current)
	if e == sql.ErrNoRows {
		return Invalid
	}
	if e != nil {
		return e
	}
	detail, e := approvalDetail(ctx, tx, c, id, true)
	if e != nil {
		return e
	}
	if len(detail.Items) == 0 || detail.Token != p.Token {
		return Conflict
	}
	known := map[string]bool{}
	for _, v := range detail.Items {
		known[v.ID] = true
		if p.Action == "approve" && selected[v.ID] && (!current || !v.ExpiresAt.After(time.Now())) {
			return Conflict
		}
	}
	for key := range selected {
		if !known[key] {
			return Invalid
		}
	}
	selectedJSON, _ := json.Marshal(p.SelectedIDs)
	// Decide the whole reviewed snapshot with one update and one history insert.
	// Large recipient lists must not require two database round trips per delivery.
	_, e = tx.ExecContext(ctx, `WITH choices AS (
 SELECT jsonb_array_elements_text($3::jsonb)::uuid id
),decided AS (
 UPDATE notification_deliveries d SET
 state=CASE WHEN $4='approve' AND d.id IN(SELECT id FROM choices) THEN 'pending' ELSE 'cancelled' END,
 detail=CASE WHEN $4='delete' THEN 'حذف از صف تأیید: ' WHEN d.id IN(SELECT id FROM choices) THEN 'تأیید ارسال: ' ELSE 'کنار گذاشته‌شده در بازبینی گیرندگان: ' END || $5,
 approved_by=CASE WHEN $4='approve' AND d.id IN(SELECT id FROM choices) THEN $6::bigint ELSE NULL END,
 approved_at=CASE WHEN $4='approve' AND d.id IN(SELECT id FROM choices) THEN now() ELSE NULL END,
 updated_at=now()
 FROM notification_events e WHERE e.id=d.event_id AND e.center=$1 AND e.id::text=$2 AND d.state='awaiting_approval'
 RETURNING d.id,d.state,d.detail
) INSERT INTO notification_delivery_history(delivery_id,state,detail) SELECT id,state,detail FROM decided`, c, id, string(selectedJSON), p.Action, p.Reason, a.ID)
	if e != nil {
		return e
	}
	_, e = tx.ExecContext(ctx, `INSERT INTO notification_approval_commands(center,actor_id,request_id,event_id,action,fingerprint,reason,selected_ids) VALUES($1,$2,$3,$4,$5,$6,$7,$8)`, c, a.ID, p.RequestID, id, p.Action, fingerprint[:], p.Reason, string(selectedJSON))
	if e != nil {
		return e
	}
	return tx.Commit()
}
