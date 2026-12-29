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
	mime := ""
	if len(data) > 12 && string(data[4:8]) == "ftyp" {
		mime = "video/mp4"
	} else if len(data) > 4 && data[0] == 0x1a && data[1] == 0x45 && data[2] == 0xdf && data[3] == 0xa3 {
		mime = "video/webm"
	}
	if mime != "" {
		if len(data) > 30<<20 {
			return "", Invalid
		}
	} else {
		cfg, kind, e := image.DecodeConfig(bytes.NewReader(data))
		if e != nil || len(data) > 3<<20 || cfg.Width > 12000 || cfg.Height > 12000 || cfg.Width*cfg.Height > 36000000 {
			return "", Invalid
		}
		if kind != "png" && kind != "jpeg" {
			return "", Invalid
		}
		mime = "image/" + kind
	}
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return "", e
	}
	defer tx.Rollback()
	actor, e := authorizeCenter(ctx, tx, token, "site.edit", s.center())
	if e != nil {
		return "", e
	}
	var id string
	e = tx.QueryRowContext(ctx, "INSERT INTO site_media(mime,data,actor,center) VALUES($1,$2,$3,$4) RETURNING id", mime, data, actor, s.center()).Scan(&id)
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
