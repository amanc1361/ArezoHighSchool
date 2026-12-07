package classroom

import (
	"archive/zip"
	"arezo/internal/access"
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
	"unicode/utf8"
)

func fileType(name string, data []byte) (string, error) {
	if len(data) == 0 || len(data) > 10<<20 || !text(name, 180) || strings.TrimSpace(name) == "" || strings.ContainsAny(name, "/\\") || strings.IndexFunc(name, unicode.IsControl) >= 0 {
		return "", Invalid
	}
	ext := strings.ToLower(path.Ext(name))
	mime := http.DetectContentType(data)
	switch ext {
	case ".png", ".jpg", ".jpeg":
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
	case ".pdf":
		if mime == "application/pdf" {
			return mime, nil
		}
	case ".txt":
		if utf8.Valid(data) && !bytes.Contains(data, []byte{0}) && strings.HasPrefix(mime, "text/plain") {
			return "text/plain; charset=utf-8", nil
		}
	case ".docx", ".xlsx":
		z, e := zip.NewReader(bytes.NewReader(data), int64(len(data)))
		if e != nil || len(z.File) > 1000 {
			return "", Invalid
		}
		var total uint64
		types, document := false, false
		for _, f := range z.File {
			total += f.UncompressedSize64
			if total > 100<<20 {
				return "", Invalid
			}
			if f.Name == "[Content_Types].xml" {
				types = true
			}
			if ext == ".docx" && f.Name == "word/document.xml" || ext == ".xlsx" && f.Name == "xl/workbook.xml" {
				document = true
			}
		}
		if types && document {
			if ext == ".docx" {
				return "application/vnd.openxmlformats-officedocument.wordprocessingml.document", nil
			}
			return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", nil
		}
	}
	return "", Invalid
}
func (s Service) Upload(ctx context.Context, h []byte, c, id, name string, data []byte) (File, error) {
	if !uuid.MatchString(id) {
		return File{}, Invalid
	}
	return s.Repository.Upload(ctx, h, c, id, name, data)
}
func (s Service) Download(ctx context.Context, h []byte, c, id string) (File, []byte, error) {
	if !uuid.MatchString(id) {
		return File{}, nil, Invalid
	}
	return s.Repository.Download(ctx, h, c, id)
}
func (s Postgres) Upload(ctx context.Context, h []byte, c, id, name string, data []byte) (File, error) {
	out := File{}
	mime, e := fileType(name, data)
	if e != nil {
		return out, e
	}
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	if e = lock(ctx, tx, c, id); e != nil {
		return out, e
	}
	a, e := authorize(ctx, tx, h, c)
	if e != nil {
		return out, e
	}
	activity, course, e := loadActivity(ctx, tx, c, id, a)
	if e != nil {
		return out, e
	}
	if course.Staff {
		if activity.State != "draft" || activity.Kind == "assignment" && !course.CanAssign || activity.Kind == "assessment" && !course.CanGrade {
			return out, access.Denied
		}
	} else if !activity.CanSubmit {
		return out, access.Denied
	}
	var count, total int64
	if e = tx.QueryRowContext(ctx, "SELECT count(*),COALESCE(sum(octet_length(data)),0) FROM learning_files WHERE center=$1 AND activity_id::text=$2 AND owner_id=$3", c, id, a.ID).Scan(&count, &total); e != nil {
		return out, e
	}
	if count >= 30 || total+int64(len(data)) > 100<<20 {
		return out, RuleError{"سقف فایل‌های شما در این فعالیت پر شده است؛ از فایل‌های قبلی استفاده کنید."}
	}
	out = File{Name: name, Mime: mime, Size: len(data)}
	if e = tx.QueryRowContext(ctx, "INSERT INTO learning_files(center,activity_id,owner_id,name,mime,data) VALUES($1,$2,$3,$4,$5,$6) RETURNING id", c, id, a.ID, name, mime, data).Scan(&out.ID); e != nil {
		return out, e
	}
	return out, tx.Commit()
}
func (s Postgres) Download(ctx context.Context, h []byte, c, id string) (File, []byte, error) {
	out := File{}
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return out, nil, e
	}
	defer tx.Rollback()
	a, e := authorize(ctx, tx, h, c)
	if e != nil {
		return out, nil, e
	}
	var activity string
	e = tx.QueryRowContext(ctx, "SELECT activity_id FROM learning_files WHERE center=$1 AND id::text=$2", c, id).Scan(&activity)
	if e == sql.ErrNoRows {
		return out, nil, Missing
	}
	if e != nil {
		return out, nil, e
	}
	_, course, e := loadActivity(ctx, tx, c, activity, a)
	if e != nil {
		return out, nil, e
	}
	var allowed bool
	e = tx.QueryRowContext(ctx, `SELECT owner_id=$3 OR EXISTS(SELECT FROM learning_activity_files af WHERE af.center=f.center AND af.file_id=f.id) OR EXISTS(SELECT FROM learning_submission_files sf WHERE sf.center=f.center AND sf.file_id=f.id AND ($4::boolean OR sf.account_id=$3)) FROM learning_files f WHERE f.center=$1 AND f.id::text=$2`, c, id, a.ID, course.Staff).Scan(&allowed)
	if e != nil {
		return out, nil, e
	}
	if !allowed {
		return out, nil, access.Denied
	}
	var data []byte
	e = tx.QueryRowContext(ctx, "SELECT id,name,mime,octet_length(data),data FROM learning_files WHERE center=$1 AND id::text=$2", c, id).Scan(&out.ID, &out.Name, &out.Mime, &out.Size, &data)
	return out, data, e
}
