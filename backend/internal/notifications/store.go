package notifications

import (
	"arezo/internal/access"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"errors"
)

type Sender interface {
	SendNotification(context.Context, string, string, string, map[string]string) (string, string, string)
}
type Store struct {
	Center string
	DB     *sql.DB
	Sender Sender
	Push   *PushClient
}

func (s Store) admin(ctx context.Context, h []byte, c string) (*sql.Tx, access.Actor, error) {
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return nil, access.Actor{}, e
	}
	a, e := access.Require(ctx, tx, h, c, "notifications.manage")
	if e != nil {
		tx.Rollback()
	}
	return tx, a, e
}
func (s Store) Rules(ctx context.Context, h []byte, c string) ([]Rule, error) {
	tx, _, e := s.admin(ctx, h, c)
	if e != nil {
		return nil, e
	}
	defer tx.Rollback()
	rows, e := tx.QueryContext(ctx, `SELECT k.kind,k.title,k.category,k.scope,COALESCE(r.revision,0),r.config FROM notification_catalog k LEFT JOIN notification_rules r ON r.kind=k.kind AND r.center=$1 ORDER BY k.category,k.kind`, c)
	if e != nil {
		return nil, e
	}
	defer rows.Close()
	out := []Rule{}
	for rows.Next() {
		var v Rule
		var raw []byte
		if e = rows.Scan(&v.Kind, &v.Title, &v.Category, &v.Scope, &v.Revision, &raw); e != nil {
			return nil, e
		}
		v.Config = Default(v.Kind)
		if raw != nil {
			if e = json.Unmarshal(raw, &v.Config); e != nil {
				return nil, e
			}
		}
		out = append(out, v)
	}
	return out, rows.Err()
}
func (s Store) Save(ctx context.Context, h []byte, c, k string, p Change) (int, error) {
	tx, a, e := s.admin(ctx, h, c)
	if e != nil {
		return 0, e
	}
	defer tx.Rollback()
	var scope string
	if e = tx.QueryRowContext(ctx, "SELECT scope FROM notification_catalog WHERE kind=$1", k).Scan(&scope); e != nil {
		return 0, Invalid
	}
	if !uuid.MatchString(p.RequestID) || p.Revision < 0 {
		return 0, Invalid
	}
	if e = p.Config.Validate(scope); e != nil {
		return 0, e
	}
	raw, _ := json.Marshal(p)
	fingerprint := sha256.Sum256(append([]byte(k+":"), raw...))
	if _, e = tx.ExecContext(ctx, "SELECT pg_advisory_xact_lock(hashtext($1))", c+":notifications"); e != nil {
		return 0, e
	}
	var previous []byte
	var rev int
	e = tx.QueryRowContext(ctx, "SELECT revision,fingerprint FROM notification_rule_history WHERE center=$1 AND actor_id=$2 AND request_id=$3", c, a.ID, p.RequestID).Scan(&rev, &previous)
	if e == nil {
		if string(previous) != string(fingerprint[:]) {
			return 0, Conflict
		}
		return rev, nil
	}
	if e != sql.ErrNoRows {
		return 0, e
	}
	rev = 0
	e = tx.QueryRowContext(ctx, "SELECT revision FROM notification_rules WHERE center=$1 AND kind=$2 FOR UPDATE", c, k).Scan(&rev)
	if e != nil && e != sql.ErrNoRows {
		return 0, e
	}
	if rev != p.Revision {
		return 0, Conflict
	}
	rev++
	cfg, _ := json.Marshal(p.Config)
	_, e = tx.ExecContext(ctx, `INSERT INTO notification_rules(center,kind,revision,config,updated_by) VALUES($1,$2,$3,$4,$5) ON CONFLICT(center,kind) DO UPDATE SET revision=EXCLUDED.revision,config=EXCLUDED.config,updated_by=EXCLUDED.updated_by,updated_at=now()`, c, k, rev, string(cfg), a.ID)
	if e != nil {
		return 0, e
	}
	_, e = tx.ExecContext(ctx, `INSERT INTO notification_rule_history(center,kind,revision,config,actor_id,request_id,fingerprint) VALUES($1,$2,$3,$4,$5,$6,$7)`, c, k, rev, string(cfg), a.ID, p.RequestID, fingerprint[:])
	if e != nil {
		return 0, e
	}
	return rev, tx.Commit()
}
func (s Store) Preview(ctx context.Context, h []byte, c, k string, cfg Config) (map[string]string, error) {
	tx, _, e := s.admin(ctx, h, c)
	if e != nil {
		return nil, e
	}
	defer tx.Rollback()
	var title, scope, center, tz string
	if e = tx.QueryRowContext(ctx, "SELECT k.title,k.scope,c.title,c.timezone FROM notification_catalog k CROSS JOIN centers c WHERE k.kind=$1 AND c.slug=$2", k, c).Scan(&title, &scope, &center, &tz); e != nil {
		return nil, Invalid
	}
	if e = cfg.Validate(scope); e != nil {
		return nil, e
	}
	return preview(cfg, title, center, tz), nil
}
func currentActor(ctx context.Context, tx *sql.Tx, h []byte, c string) (int64, error) {
	var id int64
	e := tx.QueryRowContext(ctx, `SELECT m.account_id FROM sessions s JOIN memberships m USING(account_id,center) WHERE s.token_hash=$1 AND s.center=$2 AND s.expires_at>now() AND m.active AND m.deleted_at IS NULL`, h, c).Scan(&id)
	if errors.Is(e, sql.ErrNoRows) {
		e = access.Denied
	}
	return id, e
}
