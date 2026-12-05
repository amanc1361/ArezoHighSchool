package postgres

import (
	"arezo/internal/identity"
	"context"
	"database/sql"
)

func permissionCatalog(ctx context.Context, tx *sql.Tx) ([]identity.Permission, error) {
	rows, err := tx.QueryContext(ctx, "SELECT code,title,category,scope,implemented FROM permissions ORDER BY category,code")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []identity.Permission{}
	for rows.Next() {
		var p identity.Permission
		if err = rows.Scan(&p.Code, &p.Title, &p.Category, &p.Scope, &p.Implemented); err != nil {
			return nil, err
		}
		items = append(items, p)
	}
	return items, rows.Err()
}
