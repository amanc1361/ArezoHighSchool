package postgres

import (
	"arezo/internal/identity"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"github.com/lib/pq"
)

// profileAccount resolves the session to its account inside one center.
const profileFrom = ` FROM sessions s JOIN memberships m USING(account_id,center)
 JOIN accounts a ON a.id=m.account_id JOIN centers c ON c.slug=m.center JOIN roles r ON r.code=m.role
 WHERE s.token_hash=$1 AND s.center=$2 AND s.expires_at>now() AND m.active AND m.deleted_at IS NULL`

func scanProfile(row interface{ Scan(...any) error }) (identity.Profile, error) {
	var p identity.Profile
	var mobile sql.NullString
	var settings []byte
	err := row.Scan(&p.Username, &p.Name, &mobile, &p.Role, &p.RoleTitle, &p.Center, &p.CenterTitle,
		&p.HasAvatar, &p.AvatarVersion, &p.Sessions, &settings)
	if errors.Is(err, sql.ErrNoRows) {
		return p, identity.ErrDenied
	}
	if err != nil {
		return p, err
	}
	p.Mobile = mobile.String
	p.CanEditName = p.Role != "student"
	p.Settings = identity.DefaultSettings()
	if len(settings) > 0 {
		// Stored jsonb may omit keys added later; overlay onto defaults.
		var raw map[string]json.RawMessage
		if json.Unmarshal(settings, &raw) == nil {
			merged, _ := json.Marshal(p.Settings)
			var base map[string]json.RawMessage
			json.Unmarshal(merged, &base)
			for k, v := range raw {
				base[k] = v
			}
			merged, _ = json.Marshal(base)
			json.Unmarshal(merged, &p.Settings)
		}
	}
	return p, nil
}

const profileSelect = `SELECT a.username,a.display_name,a.mobile,m.role,r.title,c.slug,c.title,
 a.avatar IS NOT NULL, COALESCE(extract(epoch FROM a.avatar_updated_at)::bigint,0),
 (SELECT count(*) FROM sessions x WHERE x.account_id=a.id AND x.expires_at>now()),
 a.profile_settings` + profileFrom

func (s Identity) Profile(ctx context.Context, hash []byte, center string) (identity.Profile, error) {
	return scanProfile(s.DB.QueryRowContext(ctx, profileSelect, hash, center))
}

func (s Identity) UpdateProfile(ctx context.Context, hash []byte, center string, p identity.ProfileUpdate) (identity.Profile, error) {
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return identity.Profile{}, err
	}
	defer tx.Rollback()
	// Serialize login-identifier changes within the center (same lock as the
	// membership identity trigger) so mobile uniqueness cannot race.
	if _, err = tx.ExecContext(ctx, "SELECT pg_advisory_xact_lock(hashtext($1))", "arezo.identity."+center); err != nil {
		return identity.Profile{}, err
	}
	var id int64
	var role, currentName string
	var currentMobile sql.NullString
	err = tx.QueryRowContext(ctx, `SELECT a.id,m.role,a.display_name,a.mobile`+profileFrom+` FOR UPDATE OF a`, hash, center).Scan(&id, &role, &currentName, &currentMobile)
	if errors.Is(err, sql.ErrNoRows) {
		return identity.Profile{}, identity.ErrDenied
	}
	if err != nil {
		return identity.Profile{}, err
	}
	if role == "student" && p.Name != currentName {
		return identity.Profile{}, identity.ErrDenied
	}
	// The account owner can never change their own mobile number; only a
	// system manager can (ChangeMember). Reject any different value.
	if p.Mobile != "" && p.Mobile != currentMobile.String {
		return identity.Profile{}, identity.ErrDenied
	}
	settings, _ := json.Marshal(p.Settings)
	_, err = tx.ExecContext(ctx, `UPDATE accounts SET display_name=$1,profile_settings=$2 WHERE id=$3`,
		p.Name, settings, id)
	var pg *pq.Error
	if errors.As(err, &pg) && pg.Code == "23505" {
		return identity.Profile{}, identity.ErrConflict
	}
	if errors.As(err, &pg) && pg.Code == "23514" {
		return identity.Profile{}, identity.ErrInvalid
	}
	if err != nil {
		return identity.Profile{}, err
	}
	profile, err := scanProfile(tx.QueryRowContext(ctx, profileSelect, hash, center))
	if err != nil {
		return identity.Profile{}, err
	}
	return profile, tx.Commit()
}

func (s Identity) SetAvatar(ctx context.Context, hash []byte, center string, data []byte, typ string) (int64, error) {
	var version int64
	err := s.DB.QueryRowContext(ctx, `UPDATE accounts a SET avatar=$3,avatar_type=$4,avatar_updated_at=now()
	 FROM sessions s JOIN memberships m USING(account_id,center)
	 WHERE a.id=m.account_id AND s.token_hash=$1 AND s.center=$2 AND s.expires_at>now() AND m.active AND m.deleted_at IS NULL
	 RETURNING extract(epoch FROM a.avatar_updated_at)::bigint`, hash, center, data, typ).Scan(&version)
	if errors.Is(err, sql.ErrNoRows) {
		return 0, identity.ErrDenied
	}
	return version, err
}

func (s Identity) Avatar(ctx context.Context, hash []byte, center string) ([]byte, string, int64, error) {
	var data []byte
	var typ sql.NullString
	var version int64
	err := s.DB.QueryRowContext(ctx, `SELECT a.avatar,a.avatar_type,COALESCE(extract(epoch FROM a.avatar_updated_at)::bigint,0)`+profileFrom, hash, center).Scan(&data, &typ, &version)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, "", 0, identity.ErrDenied
	}
	if err != nil {
		return nil, "", 0, err
	}
	if len(data) == 0 || !typ.Valid {
		return nil, "", 0, identity.ErrMissing
	}
	return data, typ.String, version, nil
}

func (s Identity) DeleteAvatar(ctx context.Context, hash []byte, center string) error {
	res, err := s.DB.ExecContext(ctx, `UPDATE accounts a SET avatar=NULL,avatar_type=NULL,avatar_updated_at=now()
	 FROM sessions s JOIN memberships m USING(account_id,center)
	 WHERE a.id=m.account_id AND s.token_hash=$1 AND s.center=$2 AND s.expires_at>now() AND m.active AND m.deleted_at IS NULL`, hash, center)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return identity.ErrDenied
	}
	return nil
}

func (s Identity) DeleteOtherSessions(ctx context.Context, hash []byte, center string) (int, error) {
	res, err := s.DB.ExecContext(ctx, `DELETE FROM sessions x USING sessions s
	 JOIN memberships m USING(account_id,center)
	 WHERE x.account_id=s.account_id AND x.token_hash<>s.token_hash
	 AND s.token_hash=$1 AND s.center=$2 AND s.expires_at>now() AND m.active AND m.deleted_at IS NULL`, hash, center)
	if err != nil {
		return 0, err
	}
	n, _ := res.RowsAffected()
	// Zero removed is valid only when the current session itself is valid.
	var valid bool
	if err = s.DB.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1`+profileFrom+`)`, hash, center).Scan(&valid); err != nil {
		return 0, err
	}
	if !valid {
		return 0, identity.ErrDenied
	}
	return int(n), nil
}
