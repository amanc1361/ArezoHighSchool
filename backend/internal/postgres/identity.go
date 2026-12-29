package postgres

import (
	"arezo/internal/authlimit"
	"arezo/internal/identity"
	"arezo/internal/mobile"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"github.com/lib/pq"
	"os"
	"strings"
	"time"
)

const memberDecisions = `COALESCE((SELECT jsonb_agg(jsonb_build_object('code',d.code,'title',d.title,'reason',d.reason,'groups',d.groups) ORDER BY d.code) FROM member_feature_decisions d WHERE d.center=m.center AND d.account_id=m.account_id),'[]')`

type Identity struct{ DB *sql.DB }

func (s Identity) Centers(ctx context.Context) ([]identity.Center, error) {
	rows, err := s.DB.QueryContext(ctx, "SELECT slug,title,description FROM centers ORDER BY position")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	list := []identity.Center{}
	for rows.Next() {
		var c identity.Center
		if err = rows.Scan(&c.Slug, &c.Title, &c.Description); err != nil {
			return nil, err
		}
		list = append(list, c)
	}
	return list, rows.Err()
}

// Login rate limits: repeated failures lock the account (however the
// attacker spells its identifier: username, mobile, or academy alias) and,
// at a higher threshold that tolerates shared school/NAT addresses, the
// client IP. Locks are temporary and do not extend while locked.
const (
	loginAccountLimit = 5
	loginIPLimit      = 30
	loginWindow       = 15 * time.Minute
	loginLock         = 15 * time.Minute
	loginAccountScope = "login-account"
	loginIPScope      = "login-ip"
)

func (s Identity) Issue(ctx context.Context, user, password, center string, hash []byte, expires time.Time, ip string) error {
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	// Resolve the account behind the identifier so alternating username /
	// mobile / alias cannot split the failure counter. Unknown identifiers
	// get their own counter, so lockout behaviour does not reveal whether
	// an account exists.
	identifier := strings.ToLower(user)
	if phone := mobile.Phone(user); phone != "" {
		identifier = phone
	}
	accountKey := "id:" + center + ":" + identifier
	var accountID int64
	err = tx.QueryRowContext(ctx, `SELECT a.id FROM accounts a JOIN memberships m ON m.account_id=a.id
	 WHERE (a.username=$1 OR a.mobile=nullif($3,'') OR EXISTS(SELECT FROM academy_login_aliases la WHERE la.center=m.center AND la.account_id=a.id AND la.alias=$1))
	 AND m.center=$2 AND m.deleted_at IS NULL ORDER BY a.id LIMIT 1`, user, center, mobile.Phone(user)).Scan(&accountID)
	if err == nil {
		accountKey = fmt.Sprintf("acct:%d", accountID)
	} else if !errors.Is(err, sql.ErrNoRows) {
		return err
	}
	accountBucket := authlimit.Bucket{Scope: loginAccountScope, Key: accountKey}
	ipBucket := authlimit.Bucket{Scope: loginIPScope, Key: ip}
	// Serialize attempts per account and per IP so a parallel burst cannot
	// slip past the counter before the lock is recorded. Lock order is
	// fixed (account, then IP) to avoid deadlocks.
	locks := []string{loginAccountScope + ":" + accountKey}
	if ip != "" {
		locks = append(locks, loginIPScope+":"+ip)
	}
	for _, key := range locks {
		if _, err = tx.ExecContext(ctx, "SELECT pg_advisory_xact_lock(hashtext($1))", "arezo.authlimit."+key); err != nil {
			return err
		}
	}
	if wait, err := authlimit.Check(ctx, tx, accountBucket, ipBucket); err != nil {
		return err
	} else if wait > 0 {
		return &identity.LimitedError{RetryAfter: wait}
	}
	res, err := tx.ExecContext(ctx, `INSERT INTO sessions(token_hash,account_id,center,expires_at)
 SELECT $4,a.id,m.center,$5 FROM accounts a JOIN memberships m ON m.account_id=a.id
 WHERE (a.username=$1 OR a.mobile=nullif($6,'') OR EXISTS(SELECT FROM academy_login_aliases la WHERE la.center=m.center AND la.account_id=a.id AND la.alias=$1))
 AND a.password_hash=crypt($2,a.password_hash) AND m.center=$3 AND m.deleted_at IS NULL AND m.active FOR SHARE OF m,a`, user, password, center, hash, expires, mobile.Phone(user))
	if err != nil {
		return err
	}
	n, err := res.RowsAffected()
	if err != nil {
		return err
	}
	if n == 0 {
		wait, err := authlimit.Hit(ctx, tx,
			authlimit.Rule{Bucket: accountBucket, Limit: loginAccountLimit, Window: loginWindow, Lock: loginLock},
			authlimit.Rule{Bucket: ipBucket, Limit: loginIPLimit, Window: loginWindow, Lock: loginLock})
		if err != nil {
			return err
		}
		if err = tx.Commit(); err != nil {
			return err
		}
		if wait > 0 {
			return &identity.LimitedError{RetryAfter: wait}
		}
		return identity.ErrDenied
	}
	// A successful login clears the account counter; the IP counter stays,
	// so one valid login cannot reset an attack from a shared address.
	if err = authlimit.Reset(ctx, tx, accountBucket); err != nil {
		return err
	}
	return tx.Commit()
}
func (s Identity) Current(ctx context.Context, hash []byte, center string) (identity.Workspace, error) {
	var w identity.Workspace
	var decisions []byte
	err := s.DB.QueryRowContext(ctx, `SELECT c.slug,c.title,c.description,a.display_name,r.code,r.title,a.avatar IS NOT NULL,COALESCE(extract(epoch FROM a.avatar_updated_at)::bigint,0),COALESCE(a.profile_settings->>'density','comfortable'),ARRAY(SELECT ep.code FROM effective_permissions ep WHERE ep.account_id=m.account_id AND ep.center=m.center ORDER BY ep.code),a.mobile IS NOT NULL,((m.role='admin' AND a.username=$3) OR EXISTS(SELECT FROM effective_permissions ep WHERE ep.account_id=m.account_id AND ep.center=m.center AND ep.code='sms.manage')),c.candidate_groups_enabled,COALESCE((SELECT enabled FROM online_class_settings WHERE center=m.center),false),EXISTS(
 SELECT FROM guardian_links gl
 JOIN memberships sm ON sm.account_id=gl.student_id AND sm.center=gl.center
 WHERE gl.center=m.center AND gl.guardian_id=m.account_id AND gl.active AND gl.deleted_at IS NULL
 AND sm.active AND sm.deleted_at IS NULL
 AND (now() AT TIME ZONE c.timezone)::date BETWEEN gl.starts_on AND gl.ends_on), `+memberDecisions+`
 FROM sessions s JOIN memberships m USING(account_id,center) JOIN accounts a ON a.id=m.account_id
 JOIN centers c ON c.slug=m.center JOIN roles r ON r.code=m.role
 WHERE s.token_hash=$1 AND c.slug=$2 AND m.deleted_at IS NULL AND m.active AND s.expires_at>now()`, hash, center, os.Getenv("SMS_ADMIN_USERNAME")).Scan(&w.Center.Slug, &w.Center.Title, &w.Center.Description, &w.Name, &w.Role, &w.RoleTitle, &w.HasAvatar, &w.AvatarVersion, &w.Density, pq.Array(&w.Grants), &w.HasMobile, &w.SMSAdmin, &w.CandidateGroups, &w.OnlineClass, &w.HasFamilyLinks, &decisions)
	if errors.Is(err, sql.ErrNoRows) {
		err = identity.ErrDenied
	}
	if err == nil {
		err = json.Unmarshal(decisions, &w.Features)
	}
	return w, err
}
func (s Identity) Remove(ctx context.Context, hash []byte) error {
	_, err := s.DB.ExecContext(ctx, "DELETE FROM sessions WHERE token_hash=$1", hash)
	return err
}
