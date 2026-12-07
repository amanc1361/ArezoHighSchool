package postgres

import (
	"arezo/internal/identity"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"github.com/lib/pq"
	"strings"
)

func authorizePermission(ctx context.Context, tx *sql.Tx, hash []byte, center, permission string) (string, error) {
	var username string
	err := tx.QueryRowContext(ctx, `SELECT a.username FROM sessions s JOIN memberships m USING(account_id,center)
 JOIN accounts a ON a.id=m.account_id WHERE s.token_hash=$1 AND s.center=$2 AND s.expires_at>now() AND m.deleted_at IS NULL AND m.active AND EXISTS(SELECT FROM effective_permissions ep WHERE ep.account_id=m.account_id AND ep.center=m.center AND ep.code=$3) FOR SHARE OF m`, hash, center, permission).Scan(&username)
	if errors.Is(err, sql.ErrNoRows) {
		return "", identity.ErrDenied
	}
	return username, err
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
	d := identity.Directory{Members: []identity.Member{}, Page: q.Page, PageSize: 10}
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

	const filter = " FROM memberships m JOIN accounts a ON a.id=m.account_id WHERE m.deleted_at IS NULL AND m.center=$1 AND ($2='' OR strpos(translate(a.display_name||' '||a.username||' '||coalesce(a.mobile,''),'يك','یک'),$2)>0) AND ($3='' OR a.username=$3)"
	if err = tx.QueryRowContext(ctx, "SELECT count(*)"+filter, center, search, q.Username).Scan(&d.Total); err != nil {
		return d, err
	}
	rows, err := tx.QueryContext(ctx, "SELECT a.username,a.display_name,m.role,m.active,m.grants,m.revision,"+memberDecisions+filter+" ORDER BY a.display_name,a.id LIMIT $4 OFFSET $5", center, search, q.Username, d.PageSize, (q.Page-1)*d.PageSize)

	if err != nil {
		return d, err
	}
	defer rows.Close()
	for rows.Next() {
		var m identity.Member
		var decisions []byte
		if err = rows.Scan(&m.Username, &m.Name, &m.Role, &m.Active, pq.Array(&m.Grants), &m.Revision, &decisions); err != nil {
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
	var active bool
	err = tx.QueryRowContext(ctx, `SELECT account_id,m.revision,m.role,m.active FROM memberships m JOIN accounts a ON a.id=m.account_id
 WHERE m.deleted_at IS NULL AND a.username=$1 AND m.center=$2 FOR UPDATE OF m`, user, center).Scan(&id, &revision, &role, &active)
	if errors.Is(err, sql.ErrNoRows) {
		return identity.ErrMissing
	}
	if err != nil {
		return err
	}
	if revision != p.Revision {
		return identity.ErrConflict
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
	if _, err = tx.ExecContext(ctx, "SELECT set_config('arezo.actor',$1,true)", actor); err != nil {
		return err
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
