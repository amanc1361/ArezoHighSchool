package sitecontent

import (
	"bytes"
	"context"
	"database/sql"
	"image"
	_ "image/jpeg"
	_ "image/png"
)

func (s Service) Upload(ctx context.Context, token string, data []byte) (string, error) {
	cfg, kind, e := image.DecodeConfig(bytes.NewReader(data))
	if e != nil || len(data) > 3<<20 || cfg.Width > 12000 || cfg.Height > 12000 || cfg.Width*cfg.Height > 36000000 {
		return "", Invalid
	}
	if kind != "png" && kind != "jpeg" {
		return "", Invalid
	}
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return "", e
	}
	defer tx.Rollback()
	actor, e := authorize(ctx, tx, token, "site.edit")
	if e != nil {
		return "", e
	}
	var id string
	e = tx.QueryRowContext(ctx, "INSERT INTO site_media(mime,data,actor) VALUES($1,$2,$3) RETURNING id", "image/"+kind, data, actor).Scan(&id)
	if e != nil {
		return "", e
	}
	return "/api/site/media/" + id, tx.Commit()
}
func (s Service) Media(ctx context.Context, id string) (string, []byte, error) {
	var mime string
	var data []byte
	e := s.DB.QueryRowContext(ctx, "SELECT mime,data FROM site_media WHERE deleted_at IS NULL AND id::text=$1", id).Scan(&mime, &data)
	if e == sql.ErrNoRows {
		return "", nil, Invalid
	}
	return mime, data, e
}
