package questions

import (
	"arezo/internal/access"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"errors"
)

type SharingCommand struct {
	RequestID        string `json:"requestId"`
	ExpectedVersion  int    `json:"expectedVersion"`
	ExpectedRevision int    `json:"expectedRevision"`
	Public           bool   `json:"public"`
}

func (s Service) Share(ctx context.Context, h []byte, c, id string, p SharingCommand) (Version, error) {
	repo, ok := s.Repository.(interface {
		Share(context.Context, []byte, string, string, SharingCommand) (Version, error)
	})
	if !ok {
		return Version{}, Invalid
	}
	return repo.Share(ctx, h, c, id, p)
}
func (s Postgres) Share(ctx context.Context, h []byte, c, id string, p SharingCommand) (Version, error) {
	if !uuid.MatchString(id) || !uuid.MatchString(p.RequestID) || p.ExpectedVersion < 1 || p.ExpectedRevision < 0 {
		return Version{}, Invalid
	}
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return Version{}, e
	}
	defer tx.Rollback()
	a, e := access.Require(ctx, tx, h, c, "questions.design")
	if e != nil {
		return Version{}, e
	}
	if _, e = tx.ExecContext(ctx, "SELECT pg_advisory_xact_lock(hashtext($1))", c+":question-sharing:"+p.RequestID); e != nil {
		return Version{}, e
	}
	raw, _ := json.Marshal(struct {
		ID      string
		Command SharingCommand
	}{id, p})
	hash := sha256.Sum256(raw)
	var previous []byte
	e = tx.QueryRowContext(ctx, "SELECT fingerprint FROM question_sharing_commands WHERE center=$1 AND actor_id=$2 AND request_id=$3", c, a.ID, p.RequestID).Scan(&previous)
	if e == nil {
		if string(previous) != string(hash[:]) {
			return Version{}, Conflict
		}
		return read(ctx, tx, a, c, id, 0)
	}
	if !errors.Is(e, sql.ErrNoRows) {
		return Version{}, e
	}
	var owner int64
	var version, revision int
	e = tx.QueryRowContext(ctx, "SELECT author_id,current_version,sharing_revision FROM questions WHERE center=$1 AND id::text=$2 AND deleted_at IS NULL FOR UPDATE", c, id).Scan(&owner, &version, &revision)
	if errors.Is(e, sql.ErrNoRows) {
		return Version{}, Missing
	}
	if e != nil {
		return Version{}, e
	}
	if owner != a.ID {
		return Version{}, access.Denied
	}
	if version != p.ExpectedVersion || revision != p.ExpectedRevision {
		return Version{}, Conflict
	}
	revision++
	if _, e = tx.ExecContext(ctx, "UPDATE questions SET is_public=$3,sharing_revision=$4 WHERE center=$1 AND id::text=$2", c, id, p.Public, revision); e != nil {
		return Version{}, e
	}
	if _, e = tx.ExecContext(ctx, `INSERT INTO question_sharing_commands(center,actor_id,request_id,question_id,revision,is_public,fingerprint) VALUES($1,$2,$3,$4,$5,$6,$7)`, c, a.ID, p.RequestID, id, revision, p.Public, hash[:]); e != nil {
		return Version{}, e
	}
	out, e := read(ctx, tx, a, c, id, 0)
	if e != nil {
		return out, e
	}
	return out, tx.Commit()
}
