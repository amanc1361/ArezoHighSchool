package postgres

import (
	"arezo/internal/identity"
	"context"
	"database/sql"
	"errors"
	"github.com/lib/pq"
)

func (s Identity) CreateRole(ctx context.Context, hash []byte, center string, p identity.NewRole) error {
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return e
	}
	defer tx.Rollback()
	actor, e := authorizePermission(ctx, tx, hash, center, "roles.manage")
	if e != nil {
		return e
	}
	var valid bool
	e = tx.QueryRowContext(ctx, "SELECT NOT EXISTS(SELECT FROM unnest($1::text[]) x WHERE NOT EXISTS(SELECT FROM permissions WHERE code=x AND scope<>'system'))", pq.Array(p.Grants)).Scan(&valid)
	if e != nil {
		return e
	}
	if !valid {
		return identity.ErrInvalid
	}

	// A delegated roles.manage holder may only bundle permissions they
	// hold themselves, and a role covering the whole catalog (full
	// permissions) is main-admin only.
	var assignable bool
	e = tx.QueryRowContext(ctx, `SELECT $4 OR (
	 NOT EXISTS(SELECT FROM unnest($3::text[]) requested WHERE NOT EXISTS(SELECT FROM effective_permissions ep WHERE ep.account_id=$1 AND ep.center=$2 AND ep.code=requested))
	 AND EXISTS(SELECT FROM permissions perm WHERE perm.scope<>'system' AND NOT (perm.code=ANY($3::text[]))))`,
		actor.accountID, center, pq.Array(p.Grants), actor.mainAdmin()).Scan(&assignable)
	if e != nil {
		return e
	}
	if !assignable {
		return identity.ErrDenied
	}
	var code string
	e = tx.QueryRowContext(ctx, "INSERT INTO roles(code,title,center) VALUES(gen_random_uuid()::text,$1,$2) RETURNING code", p.Title, center).Scan(&code)
	var pg *pq.Error
	if errors.As(e, &pg) && pg.Code == "23505" {
		return identity.ErrConflict
	}
	if e != nil {
		return e
	}
	if _, e = tx.ExecContext(ctx, "INSERT INTO role_permissions SELECT $1,unnest($2::text[]) ON CONFLICT DO NOTHING", code, pq.Array(p.Grants)); e != nil {
		return e
	}
	if _, e = tx.ExecContext(ctx, "INSERT INTO role_history(role,actor,permissions) VALUES($1,$2,$3)", code, actor.username, pq.Array(p.Grants)); e != nil {
		return e
	}
	return tx.Commit()
}

func roleChoices(ctx context.Context, tx *sql.Tx, center string) ([]identity.Choice, error) {
	rows, e := tx.QueryContext(ctx, "SELECT code,title,ARRAY(SELECT permission FROM role_permissions WHERE role=roles.code ORDER BY permission) FROM roles WHERE deleted_at IS NULL AND (center IS NULL OR center=$1) ORDER BY title", center)
	if e != nil {
		return nil, e
	}
	defer rows.Close()
	items := []identity.Choice{}
	for rows.Next() {
		var c identity.Choice
		if e = rows.Scan(&c.Code, &c.Title, pq.Array(&c.Grants)); e != nil {
			return nil, e
		}
		items = append(items, c)
	}
	return items, rows.Err()
}
