package migrations

import (
	"context"
	"database/sql"
	_ "embed"
	"fmt"
)

//go:embed 001_identity.sql
var identity string

//go:embed 002_membership_history.sql
var membershipHistory string

//go:embed 003_member_access.sql
var memberAccess string

//go:embed 004_group_access.sql
var groupAccess string

//go:embed 005_mobile.sql
var mobile string

//go:embed 006_mobile_invitations.sql
var invitations string

//go:embed 007_permissions.sql
var permissions string

//go:embed 008_custom_roles.sql
var customRoles string

//go:embed 009_site_content.sql
var siteContent string

//go:embed demo.sql
var demo string

func Apply(ctx context.Context, db *sql.DB, seed bool) error {
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err = tx.ExecContext(ctx, "SELECT pg_advisory_xact_lock(hashtext('arezo.migrations'))"); err != nil {
		return err
	}
	if _, err = tx.ExecContext(ctx, "CREATE TABLE IF NOT EXISTS schema_versions(version integer PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())"); err != nil {
		return err
	}
	for i, script := range []string{identity, membershipHistory, memberAccess, groupAccess, mobile, invitations, permissions, customRoles, siteContent} {
		var present bool
		if err = tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT FROM schema_versions WHERE version=$1)", i+1).Scan(&present); err != nil {
			return err
		}
		if present {
			continue
		}
		if _, err = tx.ExecContext(ctx, script); err != nil {
			return fmt.Errorf("migration %d: %w", i+1, err)
		}
		if _, err = tx.ExecContext(ctx, "INSERT INTO schema_versions(version) VALUES($1)", i+1); err != nil {
			return err
		}
	}
	if seed {
		if _, err = tx.ExecContext(ctx, demo); err != nil {
			return err
		}
	}
	return tx.Commit()
}
