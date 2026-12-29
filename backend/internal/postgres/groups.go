package postgres

import (
	"arezo/internal/identity"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"github.com/lib/pq"
)

const policySnapshot = `SELECT jsonb_build_object('revision',p.revision,
'enabled',ARRAY(SELECT feature FROM center_features WHERE center=p.center ORDER BY feature),
'groups',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',g.id,'title',g.title,
'members',ARRAY(SELECT a.username FROM candidate_group_members gm JOIN accounts a ON a.id=gm.account_id JOIN memberships live ON live.account_id=gm.account_id AND live.center=gm.center AND live.deleted_at IS NULL WHERE gm.center=g.center AND gm.group_id=g.id ORDER BY a.username),
'features',ARRAY(SELECT feature FROM candidate_group_features gf WHERE gf.center=g.center AND gf.group_id=g.id ORDER BY feature)) ORDER BY g.title)
 FROM candidate_groups g WHERE g.deleted_at IS NULL AND g.center=p.center),'[]'),
'individuals',COALESCE((SELECT jsonb_agg(jsonb_build_object('username',a.username,'feature',i.feature,'allowed',i.allowed) ORDER BY a.username,i.feature)
 FROM individual_features i JOIN accounts a ON a.id=i.account_id JOIN memberships live ON live.account_id=i.account_id AND live.center=i.center AND live.deleted_at IS NULL WHERE i.center=p.center),'[]'))
 FROM center_policies p JOIN centers c ON c.slug=p.center WHERE p.center=$1 AND c.candidate_groups_enabled`

func readPolicy(ctx context.Context, tx *sql.Tx, center string) (identity.Policy, error) {
	var p identity.Policy
	var raw []byte
	err := tx.QueryRowContext(ctx, policySnapshot, center).Scan(&raw)
	if errors.Is(err, sql.ErrNoRows) {
		return p, identity.ErrDenied
	}
	if err != nil {
		return p, err
	}
	err = json.Unmarshal(raw, &p)
	return p, err
}
func (s Identity) GroupPolicy(ctx context.Context, hash []byte, center string) (identity.Policy, error) {
	var p identity.Policy
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return p, err
	}
	defer tx.Rollback()
	if _, err = authorizePermission(ctx, tx, hash, center, "groups.manage"); err != nil {
		return p, err
	}
	return readPolicy(ctx, tx, center)
}
func (s Identity) SaveGroupPolicy(ctx context.Context, hash []byte, center string, p identity.Policy) error {
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	actor, err := authorizePermission(ctx, tx, hash, center, "groups.manage")
	if err != nil {
		return err
	}
	var rev int64
	err = tx.QueryRowContext(ctx, "SELECT revision FROM center_policies WHERE center=$1 FOR UPDATE", center).Scan(&rev)
	if errors.Is(err, sql.ErrNoRows) {
		return identity.ErrDenied
	}
	if err != nil {
		return err
	}
	before, err := readPolicy(ctx, tx, center)
	if err != nil {
		return err
	}
	if rev != p.Revision {
		return identity.ErrConflict
	}
	if err = replacePolicy(ctx, tx, center, p); err != nil {
		var pg *pq.Error
		if errors.As(err, &pg) && (pg.Code.Class() == "23" || pg.Code == "22P02") {
			return identity.ErrInvalid
		}
		return err
	}
	oldJSON, err := json.Marshal(before)
	if err != nil {
		return err
	}
	p.Revision++
	newJSON, err := json.Marshal(p)
	if err != nil {
		return err
	}
	if _, err = tx.ExecContext(ctx, "UPDATE center_policies SET revision=$2 WHERE center=$1", center, p.Revision); err != nil {
		return err
	}
	if _, err = tx.ExecContext(ctx, "INSERT INTO policy_changes(center,revision,actor,before_state,after_state) VALUES($1,$2,$3,$4,$5)", center, p.Revision, actor.username, string(oldJSON), string(newJSON)); err != nil {
		return err
	}
	return tx.Commit()
}
func replacePolicy(ctx context.Context, tx *sql.Tx, center string, p identity.Policy) error {
	for _, stmt := range []string{"DELETE FROM individual_features WHERE center=$1 AND account_id IN(SELECT account_id FROM memberships WHERE center=$1 AND deleted_at IS NULL)", "DELETE FROM center_features WHERE center=$1", "DELETE FROM candidate_group_members WHERE center=$1 AND account_id IN(SELECT account_id FROM memberships WHERE center=$1 AND deleted_at IS NULL) AND group_id IN(SELECT id FROM candidate_groups WHERE center=$1 AND deleted_at IS NULL)", "DELETE FROM candidate_group_features WHERE center=$1 AND group_id IN(SELECT id FROM candidate_groups WHERE center=$1 AND deleted_at IS NULL)"} {
		if _, err := tx.ExecContext(ctx, stmt, center); err != nil {
			return err
		}
	}
	ids := make([]string, 0, len(p.Groups))
	seen := map[string]bool{}
	for _, g := range p.Groups {
		if seen[g.ID] {
			return identity.ErrInvalid
		}
		seen[g.ID] = true
		ids = append(ids, g.ID)
	}
	var omitted bool
	if err := tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT FROM candidate_groups WHERE center=$1 AND deleted_at IS NULL AND NOT(id=ANY($2::uuid[])))", center, pq.Array(ids)).Scan(&omitted); err != nil {
		return err
	}
	if omitted {
		return identity.ErrConflict
	}
	if _, err := tx.ExecContext(ctx, "INSERT INTO center_features SELECT $1,unnest($2::text[])", center, pq.Array(p.Enabled)); err != nil {
		return err
	}
	for _, g := range p.Groups {
		if _, err := tx.ExecContext(ctx, "INSERT INTO candidate_groups(center,id,title) VALUES($1,$2,$3) ON CONFLICT(center,id) DO UPDATE SET title=EXCLUDED.title", center, g.ID, g.Title); err != nil {
			return err
		}
		if _, err := tx.ExecContext(ctx, "INSERT INTO candidate_group_features SELECT $1,$2,unnest($3::text[])", center, g.ID, pq.Array(g.Features)); err != nil {
			return err
		}
		if _, err := tx.ExecContext(ctx, `INSERT INTO candidate_group_members SELECT $1,$2,(SELECT a.id FROM accounts a JOIN memberships m ON m.account_id=a.id WHERE a.username=u AND m.center=$1 AND m.deleted_at IS NULL AND m.role='student') FROM unnest($3::text[]) u`, center, g.ID, pq.Array(g.Members)); err != nil {
			return err
		}
	}
	for _, i := range p.Individuals {
		if _, err := tx.ExecContext(ctx, "INSERT INTO individual_features SELECT $1,(SELECT account_id FROM memberships WHERE center=$1 AND username=$2),$3,$4", center, i.Username, i.Feature, i.Allowed); err != nil {
			return err
		}
	}
	return nil
}
