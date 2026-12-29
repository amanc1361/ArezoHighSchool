package postgres

import (
	"arezo/internal/identity"
	"arezo/internal/mobile"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"github.com/lib/pq"
	"os"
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
func (s Identity) Issue(ctx context.Context, user, password, center string, hash []byte, expires time.Time) error {
	res, err := s.DB.ExecContext(ctx, `INSERT INTO sessions(token_hash,account_id,center,expires_at)
 SELECT $4,a.id,m.center,$5 FROM accounts a JOIN memberships m ON m.account_id=a.id
 WHERE (a.username=$1 OR a.mobile=nullif($6,'') OR EXISTS(SELECT FROM academy_login_aliases la WHERE la.center=m.center AND la.account_id=a.id AND la.alias=$1))
 AND a.password_hash=crypt($2,a.password_hash) AND m.center=$3 AND m.deleted_at IS NULL AND m.active FOR SHARE OF m,a`, user, password, center, hash, expires, mobile.Phone(user))
	if err != nil {
		return err
	}
	n, err := res.RowsAffected()
	if err == nil && n == 0 {
		return identity.ErrDenied
	}
	return err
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
