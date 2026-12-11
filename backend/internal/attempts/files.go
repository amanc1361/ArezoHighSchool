package attempts

import (
	"arezo/internal/questions"
	"arezo/internal/questions/questiontype"
	"bytes"
	"context"
	"database/sql"
	"image"
	_ "image/jpeg"
	_ "image/png"
	"net/http"
	"path"
	"strings"
	"unicode"
)

func fileType(name string, data []byte) (string, error) {
	if len(data) < 1 || len(data) > 8<<20 || len(name) > 180 || strings.TrimSpace(name) == "" || strings.ContainsAny(name, "/\\") || strings.IndexFunc(name, unicode.IsControl) >= 0 {
		return "", Invalid
	}
	ext := strings.ToLower(path.Ext(name))
	typ := http.DetectContentType(data)
	if ext == ".pdf" && typ == "application/pdf" {
		return typ, nil
	}
	if ext == ".png" || ext == ".jpg" || ext == ".jpeg" {
		cfg, kind, e := image.DecodeConfig(bytes.NewReader(data))
		if e != nil || cfg.Width < 1 || cfg.Height < 1 || cfg.Width > 12000 || cfg.Height > 12000 || cfg.Width*cfg.Height > 36000000 {
			return "", Invalid
		}
		if kind == "png" && ext == ".png" {
			return "image/png", nil
		}
		if kind == "jpeg" && (ext == ".jpg" || ext == ".jpeg") {
			return "image/jpeg", nil
		}
	}
	return "", Invalid
}
func (s Store) Upload(ctx context.Context, h []byte, c, id, qid, request, name string, data []byte) (File, error) {
	var out File
	if !uuid.MatchString(request) {
		return out, Invalid
	}
	typ, e := fileType(name, data)
	if e != nil {
		return out, e
	}
	tx, a, x, e := beginAttempt(ctx, s.DB, h, c, id)
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	v, e := loadView(ctx, tx, c, id, a, x)
	if e != nil {
		return out, e
	}
	var old []byte
	e = tx.QueryRowContext(ctx, "SELECT id,question_id,name,mime,octet_length(data),data FROM exam_attempt_files WHERE center=$1 AND attempt_id=$2 AND request_id=$3", c, id, request).Scan(&out.ID, &out.QuestionID, &out.Name, &out.Mime, &out.Size, &old)
	if e == nil {
		if out.QuestionID != qid || out.Name != name || !bytes.Equal(old, data) {
			return out, Conflict
		}
		return out, tx.Commit()
	}
	if e != sql.ErrNoRows {
		return out, e
	}
	if v.Receipt != nil {
		if e = tx.Commit(); e != nil {
			return out, e
		}
		return out, Closed
	}
	q := v.Questions[v.Position]
	if q.ID != qid || (q.Kind != questiontype.File && q.Kind != questiontype.Artwork) {
		return out, Invalid
	}
	var count, total int
	if e = tx.QueryRowContext(ctx, "SELECT count(*),coalesce(sum(octet_length(data)),0) FROM exam_attempt_files WHERE center=$1 AND attempt_id=$2", c, id).Scan(&count, &total); e != nil {
		return out, e
	}
	if count >= 25 || total+len(data) > 50<<20 {
		return out, Invalid
	}
	// Uploads do not move the answer cursor or silently attach themselves to an answer.
	now, e := clock(ctx, tx)
	if e != nil {
		return out, e
	}
	if !now.Before(v.DueAt) {
		return out, Closed
	}
	out = File{QuestionID: qid, Name: name, Mime: typ, Size: len(data)}
	e = tx.QueryRowContext(ctx, "INSERT INTO exam_attempt_files(center,attempt_id,question_id,request_id,name,mime,data) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id", c, id, qid, request, name, typ, data).Scan(&out.ID)
	if e != nil {
		return out, e
	}
	return out, tx.Commit()
}
func (s Store) Download(ctx context.Context, h []byte, c, id, fid string) (File, []byte, error) {
	var f File
	tx, a, x, e := beginAttempt(ctx, s.DB, h, c, id)
	if e != nil {
		return f, nil, e
	}
	defer tx.Rollback()
	v, e := loadView(ctx, tx, c, id, a, x)
	if e != nil {
		return f, nil, e
	}
	var data []byte
	e = tx.QueryRowContext(ctx, "SELECT id,question_id,name,mime,octet_length(data),data FROM exam_attempt_files WHERE center=$1 AND attempt_id=$2 AND id::text=$3", c, v.ID, fid).Scan(&f.ID, &f.QuestionID, &f.Name, &f.Mime, &f.Size, &data)
	if e == sql.ErrNoRows {
		return f, nil, Missing
	}
	if e != nil {
		return f, nil, e
	}
	return f, data, tx.Commit()
}
func (s Store) Image(ctx context.Context, h []byte, c, id, imageID string) (string, []byte, error) {
	v, e := s.Read(ctx, h, c, id)
	if e != nil {
		return "", nil, e
	}
	for _, q := range v.Questions {
		if q.ImageID == imageID || (q.Reference != nil && q.Reference.ImageID == imageID) {
			return (questions.Postgres{DB: s.DB}).LoadReference(ctx, c, imageID, q.ID, q.Version)
		}
	}
	return "", nil, Missing
}
