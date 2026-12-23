package sitecontent

import (
	"arezo/internal/access"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net/mail"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"
)

var Limited = errors.New("site message limit")
var messageUUID = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)

type MessageInput struct {
	RequestID string `json:"requestId"`
	Name      string `json:"name"`
	Email     string `json:"email"`
	Phone     string `json:"phone"`
	Body      string `json:"body"`
	Website   string `json:"website"`
}
type MessageReceipt struct {
	ID        string    `json:"id"`
	CreatedAt time.Time `json:"createdAt"`
}
type Message struct {
	MessageReceipt
	Name     string `json:"name"`
	Email    string `json:"email"`
	Phone    string `json:"phone"`
	Body     string `json:"body"`
	State    string `json:"state"`
	Revision int    `json:"revision"`
}
type MessagePage struct {
	Items    []Message `json:"items"`
	Total    int       `json:"total"`
	Page     int       `json:"page"`
	PageSize int       `json:"pageSize"`
}
type MessageAction struct {
	RequestID        string `json:"requestId"`
	ExpectedRevision int    `json:"expectedRevision"`
	State            string `json:"state"`
}

func (s Service) SubmitMessage(ctx context.Context, p MessageInput) (MessageReceipt, error) {
	out := MessageReceipt{}
	p.Name = strings.TrimSpace(p.Name)
	p.Email = strings.ToLower(strings.TrimSpace(p.Email))
	p.Phone = strings.TrimSpace(p.Phone)
	p.Body = strings.TrimSpace(p.Body)
	email, e := mail.ParseAddress(p.Email)
	if !validCenter(s.center()) || !messageUUID.MatchString(p.RequestID) || p.Website != "" || utf8.RuneCountInString(p.Name) < 2 || utf8.RuneCountInString(p.Name) > 120 || len(p.Email) > 254 || e != nil || email.Address != p.Email || utf8.RuneCountInString(p.Phone) > 80 || utf8.RuneCountInString(p.Body) < 5 || utf8.RuneCountInString(p.Body) > 5000 {
		return out, Invalid
	}
	raw, _ := json.Marshal(p)
	fingerprint := sha256.Sum256(raw)
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	if _, e = tx.ExecContext(ctx, "SELECT pg_advisory_xact_lock(hashtext($1))", s.center()+":public-contact"); e != nil {
		return out, e
	}
	var prior []byte
	e = tx.QueryRowContext(ctx, "SELECT id,created_at,fingerprint FROM site_messages WHERE center=$1 AND request_id=$2", s.center(), p.RequestID).Scan(&out.ID, &out.CreatedAt, &prior)
	if e == nil {
		if string(prior) != string(fingerprint[:]) {
			return out, Conflict
		}
		return out, nil
	}
	if !errors.Is(e, sql.ErrNoRows) {
		return out, e
	}
	if _, e = tx.ExecContext(ctx, "DELETE FROM site_message_limits WHERE center=$1 AND window_start<now()-interval '2 days'", s.center()); e != nil {
		return out, e
	}
	digest := sha256.Sum256([]byte(p.Email))
	for _, limit := range []struct {
		key string
		max int
	}{{"all", 200}, {"email:" + hex.EncodeToString(digest[:]), 10}} {
		var used int
		e = tx.QueryRowContext(ctx, `INSERT INTO site_message_limits(center,bucket,used) VALUES($1,$2,1) ON CONFLICT(center,bucket) DO UPDATE SET used=CASE WHEN site_message_limits.window_start<now()-interval '1 hour' THEN 1 ELSE site_message_limits.used+1 END,window_start=CASE WHEN site_message_limits.window_start<now()-interval '1 hour' THEN now() ELSE site_message_limits.window_start END RETURNING used`, s.center(), limit.key).Scan(&used)
		if e != nil {
			return out, e
		}
		if used > limit.max {
			return out, Limited
		}
	}
	e = tx.QueryRowContext(ctx, "INSERT INTO site_messages(center,request_id,name,email,phone,body,fingerprint) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id,created_at", s.center(), p.RequestID, p.Name, p.Email, p.Phone, p.Body, fingerprint[:]).Scan(&out.ID, &out.CreatedAt)
	if e != nil {
		return out, e
	}
	return out, tx.Commit()
}
func (s Service) Messages(ctx context.Context, h []byte, page int, state, q string) (MessagePage, error) {
	out := MessagePage{Items: []Message{}, Page: page, PageSize: 20}
	if out.Page == 0 {
		out.Page = 1
	}
	q = strings.TrimSpace(q)
	if !validCenter(s.center()) || out.Page < 1 || out.Page > 10000 || utf8.RuneCountInString(q) > 100 || (state != "" && state != "new" && state != "read" && state != "closed") {
		return out, Invalid
	}
	tx, e := s.DB.BeginTx(ctx, &sql.TxOptions{Isolation: sql.LevelRepeatableRead})
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	if _, e = access.Require(ctx, tx, h, s.center(), "site.messages"); e != nil {
		return out, e
	}
	const filter = ` FROM site_messages WHERE center=$1 AND ($2='' OR state=$2) AND ($3='' OR strpos(translate(name||' '||email||' '||body,'يك','یک'),translate($3,'يك','یک'))>0)`
	if e = tx.QueryRowContext(ctx, "SELECT count(*)"+filter, s.center(), state, q).Scan(&out.Total); e != nil {
		return out, e
	}
	last := (out.Total + 19) / 20
	if last < 1 {
		last = 1
	}
	if out.Page > last {
		out.Page = last
	}
	rows, e := tx.QueryContext(ctx, "SELECT id,created_at,name,email,phone,body,state,revision"+filter+" ORDER BY created_at DESC,id LIMIT 20 OFFSET $4", s.center(), state, q, (out.Page-1)*20)
	if e != nil {
		return out, e
	}
	defer rows.Close()
	for rows.Next() {
		var m Message
		if e = rows.Scan(&m.ID, &m.CreatedAt, &m.Name, &m.Email, &m.Phone, &m.Body, &m.State, &m.Revision); e != nil {
			return out, e
		}
		out.Items = append(out.Items, m)
	}
	return out, rows.Err()
}
func (s Service) ChangeMessage(ctx context.Context, h []byte, id string, p MessageAction) error {
	if !validCenter(s.center()) || !messageUUID.MatchString(id) || !messageUUID.MatchString(p.RequestID) || p.ExpectedRevision < 1 || (p.State != "new" && p.State != "read" && p.State != "closed") {
		return Invalid
	}
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return e
	}
	defer tx.Rollback()
	a, e := access.Require(ctx, tx, h, s.center(), "site.messages")
	if e != nil {
		return e
	}
	if _, e = tx.ExecContext(ctx, "SELECT pg_advisory_xact_lock(hashtext($1))", s.center()+":site-message:"+p.RequestID); e != nil {
		return e
	}
	raw, _ := json.Marshal(struct {
		ID     string
		Action MessageAction
	}{id, p})
	hash := sha256.Sum256(raw)
	var prior []byte
	e = tx.QueryRowContext(ctx, "SELECT fingerprint FROM site_message_actions WHERE center=$1 AND actor_id=$2 AND request_id=$3", s.center(), a.ID, p.RequestID).Scan(&prior)
	if e == nil {
		if string(prior) != string(hash[:]) {
			return Conflict
		}
		return nil
	}
	if !errors.Is(e, sql.ErrNoRows) {
		return e
	}
	var revision int
	e = tx.QueryRowContext(ctx, "UPDATE site_messages SET state=$3,revision=revision+1,updated_at=now() WHERE center=$1 AND id=$2 AND revision=$4 RETURNING revision", s.center(), id, p.State, p.ExpectedRevision).Scan(&revision)
	if errors.Is(e, sql.ErrNoRows) {
		return Conflict
	}
	if e != nil {
		return e
	}
	if _, e = tx.ExecContext(ctx, "INSERT INTO site_message_actions(center,actor_id,request_id,message_id,fingerprint,state,revision) VALUES($1,$2,$3,$4,$5,$6,$7)", s.center(), a.ID, p.RequestID, id, hash[:], p.State, revision); e != nil {
		return e
	}
	return tx.Commit()
}
