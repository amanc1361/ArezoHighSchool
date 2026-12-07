package access

import (
	"context"
	"database/sql"
	"errors"
)

var Denied = errors.New("access denied")

type Actor struct {
	ID       int64
	Username string
}

func Require(ctx context.Context, tx *sql.Tx, hash []byte, center, permission string) (Actor, error) {
	var a Actor
	e := tx.QueryRowContext(ctx, `SELECT a.id,a.username FROM sessions s JOIN memberships m USING(account_id,center)
 JOIN accounts a ON a.id=m.account_id WHERE s.token_hash=$1 AND s.center=$2 AND s.expires_at>now() AND m.active
 AND EXISTS(SELECT FROM effective_permissions ep WHERE ep.account_id=m.account_id AND ep.center=m.center AND ep.code=$3)
 FOR SHARE OF m`, hash, center, permission).Scan(&a.ID, &a.Username)
	if errors.Is(e, sql.ErrNoRows) {
		return a, Denied
	}
	return a, e
}
