package postgres

import (
	"arezo/internal/authlimit"
	"arezo/internal/identity"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"github.com/lib/pq"
	"strings"
)

// actor is the authenticated member performing an identity change. The
// main admin of a center is its member with role 'admin' (the same concept
// the online-class and backup settings use); every other holder of a
// delegated permission such as members.manage is a non-main manager and
// may never grant more than they hold themselves.
type actor struct {
	username  string
	accountID int64
	role      string
}

func (a actor) mainAdmin() bool { return a.role == "admin" }

func authorizePermission(ctx context.Context, tx *sql.Tx, hash []byte, center, permission string) (actor, error) {
	var a actor
	err := tx.QueryRowContext(ctx, `SELECT a.username,m.account_id,m.role FROM sessions s JOIN memberships m USING(account_id,center)
 JOIN accounts a ON a.id=m.account_id WHERE s.token_hash=$1 AND s.center=$2 AND s.expires_at>now() AND m.deleted_at IS NULL AND m.active AND EXISTS(SELECT FROM effective_permissions ep WHERE ep.account_id=m.account_id AND ep.center=m.center AND ep.code=$3) FOR SHARE OF m`, hash, center, permission).Scan(&a.username, &a.accountID, &a.role)
	if errors.Is(err, sql.ErrNoRows) {
		return actor{}, identity.ErrDenied
	}
	return a, err
}

// canAssignAccess reports whether actor may leave a member with newRole and
// newGrants, given the member's current role/grants (empty for a new
// member). Main admins may assign anything. A delegated manager may not:
//   - assign the admin role or a permission set covering the whole catalog
//     (full permissions are main-admin only, even if the manager was
//     personally granted every permission);
//   - assign a role or grant beyond their own effective permissions
//     (no elevating themselves or anyone else above their own level);
//   - touch a member who currently holds the admin role or permissions
//     beyond the manager's own (demoting, deactivating, changing the
//     mobile of, or resetting such a member would be a takeover path).
func canAssignAccess(ctx context.Context, tx *sql.Tx, a actor, center, currentRole string, currentGrants []string, newRole string, newGrants []string) (bool, error) {
	if a.mainAdmin() {
		return true, nil
	}
	if currentGrants == nil {
		currentGrants = []string{}
	}
	if newGrants == nil {
		newGrants = []string{}
	}
	var allowed bool
	err := tx.QueryRowContext(ctx, `SELECT
	 $3<>'admin' AND $5<>'admin'
	 AND NOT EXISTS(SELECT FROM role_permissions rp WHERE rp.role=$3
	   AND NOT EXISTS(SELECT FROM effective_permissions ep WHERE ep.center=$2 AND ep.account_id=$1 AND ep.code=rp.permission))
	 AND NOT EXISTS(SELECT FROM unnest($4::text[]) g
	   WHERE NOT EXISTS(SELECT FROM effective_permissions ep WHERE ep.center=$2 AND ep.account_id=$1 AND ep.code=g))
	 AND NOT EXISTS(SELECT FROM role_permissions rp WHERE rp.role=$5
	   AND NOT EXISTS(SELECT FROM effective_permissions ep WHERE ep.center=$2 AND ep.account_id=$1 AND ep.code=rp.permission))
	 AND NOT EXISTS(SELECT FROM unnest($6::text[]) g
	   WHERE NOT EXISTS(SELECT FROM effective_permissions ep WHERE ep.center=$2 AND ep.account_id=$1 AND ep.code=g))
	 AND EXISTS(SELECT FROM permissions p WHERE p.scope<>'system'
	   AND NOT EXISTS(SELECT FROM role_permissions rp WHERE rp.role=$3 AND rp.permission=p.code)
	   AND NOT (p.code=ANY($4::text[])))`,
		a.accountID, center, newRole, pq.Array(newGrants), currentRole, pq.Array(currentGrants)).Scan(&allowed)
	return allowed, err
}

// canResetPassword reports whether actor may reset the password of a member
// currently holding targetRole/targetGrants. Only the main admin may reset
// an admin (or anyone above the actor's own level); a delegated manager
// also may not reset their own password here, bypassing the current-
// password check of the profile flow.
func canResetPassword(ctx context.Context, tx *sql.Tx, a actor, center string, targetID int64, targetRole string, targetGrants []string) (bool, error) {
	if a.mainAdmin() {
		return true, nil
	}
	if targetID == a.accountID {
		return false, nil
	}
	// Reuse the assignment hierarchy with the target's current access as
	// both the current and the resulting state.
	return canAssignAccess(ctx, tx, a, center, targetRole, targetGrants, targetRole, targetGrants)
}
func choices(ctx context.Context, tx *sql.Tx, query string) ([]identity.Choice, error) {
	rows, err := tx.QueryContext(ctx, query)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	list := []identity.Choice{}
	for rows.Next() {
		var c identity.Choice
		if err = rows.Scan(&c.Code, &c.Title); err != nil {
			return nil, err
		}
		list = append(list, c)
	}
	return list, rows.Err()
}
func (s Identity) Directory(ctx context.Context, hash []byte, center string, q identity.MemberQuery) (identity.Directory, error) {
	if q.Page < 1 {
		q.Page = 1
	}
	if q.Username != "" {
		q.Page = 1
	}
	d := identity.Directory{Members: []identity.Member{}, Pending: []identity.PendingInvitation{}, Page: q.Page, PageSize: 10}
	search := strings.NewReplacer("ي", "ی", "ك", "ک").Replace(strings.TrimSpace(q.Search))
	if q.Username != "" {
		search = ""
	}
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return d, err
	}
	defer tx.Rollback()
	if _, err = authorizePermission(ctx, tx, hash, center, "members.view"); err != nil {
		return d, err
	}
	if d.Features, err = choices(ctx, tx, "SELECT code,title FROM feature_catalog ORDER BY code"); err != nil {
		return d, err
	}
	if d.Roles, err = roleChoices(ctx, tx, center); err != nil {
		return d, err
	}
	if d.Permissions, err = permissionCatalog(ctx, tx); err != nil {
		return d, err
	}
	pendingRows, err := tx.QueryContext(ctx, `SELECT username,display_name,role,mobile FROM mobile_invitations WHERE center=$1 AND deleted_at IS NULL AND expires>now() ORDER BY display_name,username`, center)
	if err != nil {
		return d, err
	}
	for pendingRows.Next() {
		var pending identity.PendingInvitation
		if err = pendingRows.Scan(&pending.Username, &pending.Name, &pending.Role, &pending.Mobile); err != nil {
			pendingRows.Close()
			return d, err
		}
		d.Pending = append(d.Pending, pending)
	}
	if err = pendingRows.Err(); err != nil {
		pendingRows.Close()
		return d, err
	}
	pendingRows.Close()

	const filter = " FROM memberships m JOIN accounts a ON a.id=m.account_id WHERE m.deleted_at IS NULL AND m.center=$1 AND ($2='' OR strpos(translate(a.display_name||' '||a.username||' '||coalesce(a.mobile,''),'يك','یک'),$2)>0) AND ($3='' OR a.username=$3)"
	if err = tx.QueryRowContext(ctx, "SELECT count(*)"+filter, center, search, q.Username).Scan(&d.Total); err != nil {
		return d, err
	}
	rows, err := tx.QueryContext(ctx, "SELECT a.username,a.display_name,CASE WHEN COALESCE((a.profile_settings->>'showMobile')::boolean,false) THEN COALESCE(a.mobile,'') ELSE '' END,m.role,m.active,m.grants,m.revision,"+memberDecisions+filter+" ORDER BY a.display_name,a.id LIMIT $4 OFFSET $5", center, search, q.Username, d.PageSize, (q.Page-1)*d.PageSize)

	if err != nil {
		return d, err
	}
	defer rows.Close()
	for rows.Next() {
		var m identity.Member
		var decisions []byte
		if err = rows.Scan(&m.Username, &m.Name, &m.Mobile, &m.Role, &m.Active, pq.Array(&m.Grants), &m.Revision, &decisions); err != nil {
			return d, err
		}
		if err = json.Unmarshal(decisions, &m.Decisions); err != nil {
			return d, err
		}
		d.Members = append(d.Members, m)
	}
	if err = rows.Err(); err != nil {
		return d, err
	}
	return d, tx.Commit()
}
func (s Identity) ChangeMember(ctx context.Context, hash []byte, center, user string, p identity.AccessChange) error {
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	// Serialize changes to the set of administrators within a single center.
	if _, err = tx.ExecContext(ctx, "SELECT pg_advisory_xact_lock(hashtext($1))", "arezo.members."+center); err != nil {
		return err
	}
	actor, err := authorizePermission(ctx, tx, hash, center, "members.manage")
	if err != nil {
		return err
	}
	var id, revision int64
	var role string
	var grants []string
	var active bool
	err = tx.QueryRowContext(ctx, `SELECT account_id,m.revision,m.role,m.grants,m.active FROM memberships m JOIN accounts a ON a.id=m.account_id
 WHERE m.deleted_at IS NULL AND a.username=$1 AND m.center=$2 FOR UPDATE OF m`, user, center).Scan(&id, &revision, &role, pq.Array(&grants), &active)
	if errors.Is(err, sql.ErrNoRows) {
		return identity.ErrMissing
	}
	if err != nil {
		return err
	}
	if revision != p.Revision {
		return identity.ErrConflict
	}
	// Privilege-escalation guard: a delegated members.manage holder cannot
	// grant the admin role or full permissions, elevate anyone (including
	// themselves) above their own level, or modify the main admin / a
	// member above their level. See canAssignAccess.
	allowed, err := canAssignAccess(ctx, tx, actor, center, role, grants, p.Role, p.Grants)
	if err != nil {
		return err
	}
	if !allowed {
		return identity.ErrDenied
	}
	if active && role == "admin" && (!*p.Active || p.Role != "admin") {
		var other bool
		if err = tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT FROM memberships WHERE center=$1 AND active AND role='admin' AND account_id<>$2)", center, id).Scan(&other); err != nil {
			return err
		}
		if !other {
			return identity.ErrLastAdmin
		}
	}
	if _, err = tx.ExecContext(ctx, "SELECT set_config('arezo.actor',$1,true)", actor.username); err != nil {
		return err
	}
	if p.Mobile != nil {
		// Manager-only mobile change (members.manage authorized above).
		if _, err = tx.ExecContext(ctx, "SELECT pg_advisory_xact_lock(hashtext($1))", "arezo.identity."+center); err != nil {
			return err
		}
		var occupied bool
		if err = tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT FROM memberships m JOIN accounts a ON a.id=m.account_id
		 WHERE m.center=$2 AND m.account_id<>$3 AND (m.username=$1 OR a.mobile=$1))
		 OR EXISTS(SELECT FROM mobile_invitations WHERE center=$2 AND mobile=$1 AND deleted_at IS NULL AND expires>now())
		 OR EXISTS(SELECT FROM academy_login_aliases WHERE center=$2 AND alias=$1)`,
			*p.Mobile, center, id).Scan(&occupied); err != nil {
			return err
		}
		if occupied {
			return identity.ErrConflict
		}
		if _, err = tx.ExecContext(ctx, "UPDATE accounts SET mobile=$1 WHERE id=$2", *p.Mobile, id); err != nil {
			var pg *pq.Error
			if errors.As(err, &pg) && pg.Code == "23505" {
				return identity.ErrConflict
			}
			if errors.As(err, &pg) && pg.Code == "23514" {
				return identity.ErrInvalid
			}
			return err
		}
	}
	_, err = tx.ExecContext(ctx, "UPDATE memberships SET role=$1,active=$2,grants=$3 WHERE account_id=$4 AND center=$5", p.Role, *p.Active, pq.Array(p.Grants), id, center)
	var pg *pq.Error
	if errors.As(err, &pg) && (pg.Code == "23503" || pg.Code == "23514") {
		return identity.ErrInvalid
	}
	if err != nil {
		return err
	}
	return tx.Commit()
}

func (s Identity) CreateMember(ctx context.Context, hash []byte, center string, p identity.NewMember) error {
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	actor, err := authorizePermission(ctx, tx, hash, center, "members.invite")
	if err != nil {
		return err
	}
	var allowed bool
	err = tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT FROM roles WHERE code=$1 AND deleted_at IS NULL AND (center IS NULL OR center=$2))`, p.Role, center).Scan(&allowed)
	if err != nil {
		return err
	}
	if !allowed {
		return identity.ErrInvalid
	}
	// Same hierarchy as ChangeMember: creating an admin or a member with
	// full permissions is main-admin only, and a delegated manager cannot
	// create a member above their own level.
	allowed, err = canAssignAccess(ctx, tx, actor, center, "", nil, p.Role, nil)
	if err != nil {
		return err
	}
	if !allowed {
		return identity.ErrDenied
	}
	var occupied bool
	if err = tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT FROM memberships m JOIN accounts a ON a.id=m.account_id WHERE m.center=$2 AND (m.username IN ($1,$3) OR a.mobile IN ($1,$3))) OR EXISTS(SELECT FROM mobile_invitations WHERE center=$2 AND (username IN ($1,$3) OR mobile IN ($1,$3)) AND deleted_at IS NULL AND expires>now() AND username<>$1) OR EXISTS(SELECT FROM academy_login_aliases WHERE center=$2 AND alias IN ($1,$3))`, p.Username, center, p.Mobile).Scan(&occupied); err != nil {
		return err
	}
	if occupied {
		return identity.ErrConflict
	}
	if _, err = tx.ExecContext(ctx, `UPDATE mobile_invitations SET deleted_at=now() WHERE center=$1 AND username=$2 AND deleted_at IS NULL`, center, p.Username); err != nil {
		return err
	}
	var id int64
	err = tx.QueryRowContext(ctx, `INSERT INTO accounts(center,username,display_name,mobile,password_hash) VALUES($1,$2,$3,$4,crypt($5,gen_salt('bf',12))) RETURNING id`, center, p.Username, p.Name, p.Mobile, p.Password).Scan(&id)
	var pg *pq.Error
	if errors.As(err, &pg) && pg.Code == "23505" {
		return identity.ErrConflict
	}
	if err != nil {
		return err
	}
	_, err = tx.ExecContext(ctx, `INSERT INTO memberships(account_id,center,role,active) VALUES($1,$2,$3,true)`, id, center, p.Role)
	if errors.As(err, &pg) && pg.Code == "23505" {
		return identity.ErrConflict
	}
	if errors.As(err, &pg) && (pg.Code == "23503" || pg.Code == "23514") {
		return identity.ErrInvalid
	}
	if err != nil {
		return err
	}
	return tx.Commit()
}

func (s Identity) ResetMemberPassword(ctx context.Context, hash []byte, center, user string, p identity.PasswordReset) error {
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	actor, err := authorizePermission(ctx, tx, hash, center, "members.manage")
	if err != nil {
		return err
	}
	var id int64
	var role string
	var grants []string
	err = tx.QueryRowContext(ctx, `SELECT a.id,m.role,m.grants FROM accounts a JOIN memberships m ON m.account_id=a.id WHERE a.username=$1 AND m.center=$2 AND m.deleted_at IS NULL FOR UPDATE OF a,m`, user, center).Scan(&id, &role, pq.Array(&grants))
	if errors.Is(err, sql.ErrNoRows) {
		return identity.ErrMissing
	}
	if err != nil {
		return err
	}
	// Only the main admin may reset an admin's password (or anyone above
	// the actor's own level); see canResetPassword.
	allowed, err := canResetPassword(ctx, tx, actor, center, id, role, grants)
	if err != nil {
		return err
	}
	if !allowed {
		return identity.ErrDenied
	}
	if _, err = tx.ExecContext(ctx, `UPDATE accounts SET password_hash=crypt($1,gen_salt('bf',12)) WHERE id=$2`, p.Password, id); err != nil {
		return err
	}
	if _, err = tx.ExecContext(ctx, `DELETE FROM sessions WHERE account_id=$1`, id); err != nil {
		return err
	}
	// A manager reset also lifts any login lockout on the account.
	if err = authlimit.Reset(ctx, tx, authlimit.Bucket{Scope: loginAccountScope, Key: fmt.Sprintf("acct:%d", id)}); err != nil {
		return err
	}
	return tx.Commit()
}

func (s Identity) ChangePassword(ctx context.Context, hash []byte, center string, p identity.PasswordChange) error {
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var id int64
	err = tx.QueryRowContext(ctx, `SELECT a.id FROM sessions s JOIN memberships m USING(account_id,center) JOIN accounts a ON a.id=m.account_id WHERE s.token_hash=$1 AND s.center=$2 AND s.expires_at>now() AND m.active AND m.deleted_at IS NULL AND a.password_hash=crypt($3,a.password_hash) FOR UPDATE OF a`, hash, center, p.CurrentPassword).Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		return identity.ErrDenied
	}
	if err != nil {
		return err
	}
	if _, err = tx.ExecContext(ctx, `UPDATE accounts SET password_hash=crypt($1,gen_salt('bf',12)) WHERE id=$2`, p.Password, id); err != nil {
		return err
	}
	if _, err = tx.ExecContext(ctx, `DELETE FROM sessions WHERE account_id=$1 AND token_hash<>$2`, id, hash); err != nil {
		return err
	}
	return tx.Commit()
}
