package questions

import (
	"arezo/internal/access"
	"bytes"
	"context"
	"database/sql"
	"image"
	_ "image/jpeg"
	_ "image/png"
)

// Images is the private storage boundary. Its PostgreSQL adapter keeps bytes with center ownership.
type Images interface {
	Upload(context.Context, []byte, string, []byte) (string, error)
	Load(context.Context, []byte, string, string) (string, []byte, error)
}

func (s Postgres) Upload(ctx context.Context, hash []byte, center string, data []byte) (string, error) {
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return "", e
	}
	defer tx.Rollback()
	id, e := s.UploadInTransaction(ctx, tx, hash, center, data)
	if e != nil {
		return "", e
	}
	return id, tx.Commit()
}
func (s Postgres) UploadInTransaction(ctx context.Context, tx *sql.Tx, hash []byte, center string, data []byte) (string, error) {
	cfg, kind, e := image.DecodeConfig(bytes.NewReader(data))
	if e != nil || len(data) > 3<<20 || cfg.Width > 12000 || cfg.Height > 12000 || cfg.Width*cfg.Height > 36000000 {
		return "", Invalid
	}
	if kind != "png" && kind != "jpeg" {
		return "", Invalid
	}
	a, e := access.Require(ctx, tx, hash, center, "questions.design")
	if e != nil {
		return "", e
	}
	var id string
	e = tx.QueryRowContext(ctx, "INSERT INTO question_images(center,owner_id,mime,data) VALUES($1,$2,$3,$4) RETURNING id", center, a.ID, "image/"+kind, data).Scan(&id)
	if e != nil {
		return "", e
	}
	return id, nil
}
func (s Postgres) Load(ctx context.Context, hash []byte, center, id string) (string, []byte, error) {
	if !uuid.MatchString(id) {
		return "", nil, Missing
	}
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return "", nil, e
	}
	defer tx.Rollback()
	a, e := author(ctx, tx, hash, center)
	if e != nil {
		return "", nil, e
	}
	var mime string
	var data []byte
	e = tx.QueryRowContext(ctx, `SELECT mime,data FROM question_images i WHERE i.deleted_at IS NULL AND center=$1 AND id::text=$2 AND (owner_id=$3 OR EXISTS(SELECT FROM question_versions v JOIN questions q ON q.center=v.center AND q.id=v.question_id WHERE v.center=i.center AND question_version_visible(q.center,q.id,v.version,$3) AND (v.content->>'imageId'=i.id::text OR v.content->'reference'->>'imageId'=i.id::text)) OR EXISTS(SELECT FROM question_reference_versions rv JOIN question_references r ON r.center=rv.center AND r.id=rv.reference_id WHERE rv.center=i.center AND rv.image_id=i.id AND r.deleted_at IS NULL AND question_reference_visible(r.center,r.id,rv.version,$3)))`, center, id, a.ID).Scan(&mime, &data)
	if e == sql.ErrNoRows {
		e = Missing
	}
	return mime, data, e
}

// LoadReference is used only after another module has authorized a record that
// references this exact immutable question version.
func (s Postgres) LoadReference(ctx context.Context, center, imageID, questionID string, version int) (string, []byte, error) {
	var mime string
	var data []byte
	e := s.DB.QueryRowContext(ctx, `SELECT i.mime,i.data FROM question_images i JOIN question_versions v ON v.center=i.center AND (v.content->>'imageId'=i.id::text OR v.content->'reference'->>'imageId'=i.id::text) WHERE i.center=$1 AND i.id::text=$2 AND v.question_id::text=$3 AND v.version=$4`, center, imageID, questionID, version).Scan(&mime, &data)
	if e == sql.ErrNoRows {
		e = Missing
	}
	return mime, data, e
}
