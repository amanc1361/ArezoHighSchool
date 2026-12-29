// Package sharedfiles stores educational files (فایل‌های آموزشی) uploaded by
// the manager, deputy or a teacher and shared with one or more classes.
// Students of a shared class (and their guardians) may list and download.
package sharedfiles

import (
	"arezo/internal/access"
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"path/filepath"
	"regexp"
	"strings"
	"unicode/utf8"
)

var (
	Invalid  = errors.New("اطلاعات فایل معتبر نیست؛ عنوان، کلاس مقصد و نوع و حجم فایل (حداکثر ۲۰ مگابایت، PDF، عکس، Word، Excel یا PowerPoint) را بررسی کنید.")
	NotFound = errors.New("این فایل پیدا نشد یا به کلاس شما به اشتراک گذاشته نشده است.")
	uuidRe   = regexp.MustCompile("^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")
)

const (
	ViewPermission   = "files.view"
	UploadPermission = "files.upload"
	ManagePermission = "files.manage"
	MaxSize          = 20 << 20
)

type Store struct{ DB *sql.DB }

type actor struct {
	ID     int64
	Role   string
	Upload bool
	Manage bool
}

// DetectMime validates extension and magic bytes server-side and returns the
// canonical MIME type. Only PDF, images, Word, Excel and PowerPoint pass.
func DetectMime(name string, data []byte) (string, bool) {
	if len(data) == 0 || len(data) > MaxSize {
		return "", false
	}
	ext := strings.ToLower(filepath.Ext(name))
	ole := bytes.HasPrefix(data, []byte{0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1})
	zip := bytes.HasPrefix(data, []byte{'P', 'K', 3, 4})
	switch ext {
	case ".pdf":
		if bytes.HasPrefix(data, []byte("%PDF-")) {
			return "application/pdf", true
		}
	case ".png":
		if bytes.HasPrefix(data, []byte{0x89, 'P', 'N', 'G', 13, 10, 26, 10}) {
			return "image/png", true
		}
	case ".jpg", ".jpeg":
		if bytes.HasPrefix(data, []byte{0xff, 0xd8, 0xff}) {
			return "image/jpeg", true
		}
	case ".gif":
		if bytes.HasPrefix(data, []byte("GIF8")) {
			return "image/gif", true
		}
	case ".webp":
		if len(data) >= 12 && string(data[:4]) == "RIFF" && string(data[8:12]) == "WEBP" {
			return "image/webp", true
		}
	case ".doc":
		if ole {
			return "application/msword", true
		}
	case ".xls":
		if ole {
			return "application/vnd.ms-excel", true
		}
	case ".ppt":
		if ole {
			return "application/vnd.ms-powerpoint", true
		}
	case ".docx":
		if zip {
			return "application/vnd.openxmlformats-officedocument.wordprocessingml.document", true
		}
	case ".xlsx":
		if zip {
			return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", true
		}
	case ".pptx":
		if zip {
			return "application/vnd.openxmlformats-officedocument.presentationml.presentation", true
		}
	}
	return "", false
}

func (s Store) begin(ctx context.Context, hash []byte, center string) (*sql.Tx, actor, error) {
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return nil, actor{}, err
	}
	a, err := access.Require(ctx, tx, hash, center, ViewPermission)
	if err != nil {
		tx.Rollback()
		return nil, actor{}, err
	}
	out := actor{ID: a.ID}
	err = tx.QueryRowContext(ctx, `SELECT role FROM memberships WHERE account_id=$1 AND center=$2`, a.ID, center).Scan(&out.Role)
	if err != nil {
		tx.Rollback()
		return nil, actor{}, err
	}
	// Permission probes run inside the same transaction; Denied just means no.
	if _, err := access.Require(ctx, tx, hash, center, UploadPermission); err == nil {
		out.Upload = true
	}
	if _, err := access.Require(ctx, tx, hash, center, ManagePermission); err == nil {
		out.Manage = true
	}
	return tx, out, nil
}

// visibleSQL is true when the actor may see file f: owner, manager, a student
// currently in one of the shared classes, or a guardian of such a student.
// Params: $1 center, $2 actor id, $3 manage flag.
const visibleSQL = `(
 f.created_by=$2 OR $3::boolean
 OR EXISTS(SELECT FROM shared_file_classes sc
   JOIN student_class_memberships cm ON cm.center=sc.center AND cm.class_id=sc.class_id
     AND cm.deleted_at IS NULL AND CURRENT_DATE BETWEEN cm.starts_on AND cm.ends_on
   JOIN student_enrollments e ON e.center=cm.center AND e.id=cm.enrollment_id AND e.deleted_at IS NULL
   WHERE sc.center=f.center AND sc.file_id=f.id AND e.account_id=$2)
 OR EXISTS(SELECT FROM shared_file_classes sc
   JOIN student_class_memberships cm ON cm.center=sc.center AND cm.class_id=sc.class_id
     AND cm.deleted_at IS NULL AND CURRENT_DATE BETWEEN cm.starts_on AND cm.ends_on
   JOIN student_enrollments e ON e.center=cm.center AND e.id=cm.enrollment_id AND e.deleted_at IS NULL
   JOIN guardian_links gl ON gl.center=sc.center AND gl.student_id=e.account_id AND gl.guardian_id=$2
     AND gl.active AND gl.deleted_at IS NULL AND CURRENT_DATE BETWEEN gl.starts_on AND gl.ends_on
   WHERE sc.center=f.center AND sc.file_id=f.id)
)`

const classLabelSQL = `btrim(g.title || ' ' || t.title || ' ' || x.title)`

// List returns the files visible to the actor plus, for uploaders, the class
// picker options. Teachers/deputies manage their own files; the manager all.
func (s Store) List(ctx context.Context, hash []byte, center string) (json.RawMessage, error) {
	tx, a, err := s.begin(ctx, hash, center)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	var raw json.RawMessage
	err = tx.QueryRowContext(ctx, `
 SELECT jsonb_build_object(
  'canUpload',$4::boolean,'canManage',$3::boolean,'role',$5::text,
  'classes',CASE WHEN $4::boolean THEN COALESCE((
    SELECT jsonb_agg(jsonb_build_object('id',x.id,'label',`+classLabelSQL+`) ORDER BY `+classLabelSQL+`)
    FROM education_classes x
    JOIN education_catalog g ON g.center=x.center AND g.id=x.grade_id
    JOIN education_catalog t ON t.center=x.center AND t.id=x.track_id
    WHERE x.center=$1 AND x.active AND x.deleted_at IS NULL
  ),'[]') ELSE '[]'::jsonb END,
  'items',COALESCE((
    SELECT jsonb_agg(item ORDER BY created_at DESC) FROM (
      SELECT f.created_at, jsonb_build_object(
        'id',f.id,'title',f.title,'description',f.description,'fileName',f.file_name,
        'mime',f.mime,'size',f.size,'createdAt',f.created_at,'ownerName',o.display_name,
        'mine',f.created_by=$2,
        'classes',COALESCE((
          SELECT jsonb_agg(jsonb_build_object('id',x.id,'label',`+classLabelSQL+`) ORDER BY `+classLabelSQL+`)
          FROM shared_file_classes sc
          JOIN education_classes x ON x.center=sc.center AND x.id=sc.class_id
          JOIN education_catalog g ON g.center=x.center AND g.id=x.grade_id
          JOIN education_catalog t ON t.center=x.center AND t.id=x.track_id
          WHERE sc.center=f.center AND sc.file_id=f.id
        ),'[]')
      ) AS item
      FROM shared_files f JOIN accounts o ON o.id=f.created_by
      WHERE f.center=$1 AND `+visibleSQL+`
    ) visible
  ),'[]')
 )`, center, a.ID, a.Manage, a.Upload, a.Role).Scan(&raw)
	return raw, err
}

type Meta struct {
	Title       string   `json:"title"`
	Description string   `json:"description"`
	ClassIDs    []string `json:"classIds"`
}

func (m *Meta) validate() error {
	m.Title = strings.TrimSpace(m.Title)
	m.Description = strings.TrimSpace(m.Description)
	if m.Title == "" || utf8.RuneCountInString(m.Title) > 200 ||
		utf8.RuneCountInString(m.Description) > 2000 ||
		len(m.ClassIDs) == 0 || len(m.ClassIDs) > 200 {
		return Invalid
	}
	seen := map[string]bool{}
	ids := m.ClassIDs[:0]
	for _, id := range m.ClassIDs {
		id = strings.ToLower(strings.TrimSpace(id))
		if !uuidRe.MatchString(id) {
			return Invalid
		}
		if !seen[id] {
			seen[id] = true
			ids = append(ids, id)
		}
	}
	m.ClassIDs = ids
	return nil
}

func setClasses(ctx context.Context, tx *sql.Tx, center, fileID string, classIDs []string) error {
	if _, err := tx.ExecContext(ctx, `DELETE FROM shared_file_classes WHERE center=$1 AND file_id=$2`, center, fileID); err != nil {
		return err
	}
	for _, classID := range classIDs {
		result, err := tx.ExecContext(ctx, `
		 INSERT INTO shared_file_classes(center,file_id,class_id)
		 SELECT $1,$2,x.id FROM education_classes x
		 WHERE x.center=$1 AND x.id=$3 AND x.active AND x.deleted_at IS NULL`,
			center, fileID, classID)
		if err != nil {
			return err
		}
		if n, _ := result.RowsAffected(); n == 0 {
			return Invalid
		}
	}
	return nil
}

// Create stores one uploaded file and its class shares atomically.
func (s Store) Create(ctx context.Context, hash []byte, center string, meta Meta, fileName string, data []byte) (string, error) {
	if err := meta.validate(); err != nil {
		return "", err
	}
	fileName = filepath.Base(strings.TrimSpace(fileName))
	if fileName == "" || fileName == "." || utf8.RuneCountInString(fileName) > 255 {
		return "", Invalid
	}
	mime, ok := DetectMime(fileName, data)
	if !ok {
		return "", Invalid
	}
	tx, a, err := s.begin(ctx, hash, center)
	if err != nil {
		return "", err
	}
	defer tx.Rollback()
	if !a.Upload {
		return "", access.Denied
	}
	var id string
	err = tx.QueryRowContext(ctx, `
	 INSERT INTO shared_files(center,title,description,file_name,mime,size,data,created_by)
	 VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
		center, meta.Title, meta.Description, fileName, mime, len(data), data, a.ID).Scan(&id)
	if err != nil {
		return "", err
	}
	if err := setClasses(ctx, tx, center, id, meta.ClassIDs); err != nil {
		return "", err
	}
	return id, tx.Commit()
}

// ownOrManage guards edits: the owner, or a manager for any file.
func ownOrManage(ctx context.Context, tx *sql.Tx, center, id string, a actor) error {
	var owner int64
	err := tx.QueryRowContext(ctx, `SELECT created_by FROM shared_files WHERE center=$1 AND id=$2`, center, id).Scan(&owner)
	if errors.Is(err, sql.ErrNoRows) {
		return NotFound
	}
	if err != nil {
		return err
	}
	if owner != a.ID && !a.Manage {
		return access.Denied
	}
	return nil
}

func (s Store) Update(ctx context.Context, hash []byte, center, id string, meta Meta) error {
	if !uuidRe.MatchString(id) {
		return Invalid
	}
	if err := meta.validate(); err != nil {
		return err
	}
	tx, a, err := s.begin(ctx, hash, center)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if err := ownOrManage(ctx, tx, center, id, a); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, `
	 UPDATE shared_files SET title=$3,description=$4,updated_at=now() WHERE center=$1 AND id=$2`,
		center, id, meta.Title, meta.Description); err != nil {
		return err
	}
	if err := setClasses(ctx, tx, center, id, meta.ClassIDs); err != nil {
		return err
	}
	return tx.Commit()
}

func (s Store) Delete(ctx context.Context, hash []byte, center, id string) error {
	if !uuidRe.MatchString(id) {
		return Invalid
	}
	tx, a, err := s.begin(ctx, hash, center)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if err := ownOrManage(ctx, tx, center, id, a); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, `DELETE FROM shared_files WHERE center=$1 AND id=$2`, center, id); err != nil {
		return err
	}
	return tx.Commit()
}

type File struct {
	Name string
	Mime string
	Data []byte
}

// Download returns the bytes only when the actor may see the file.
func (s Store) Download(ctx context.Context, hash []byte, center, id string) (File, error) {
	if !uuidRe.MatchString(id) {
		return File{}, Invalid
	}
	tx, a, err := s.begin(ctx, hash, center)
	if err != nil {
		return File{}, err
	}
	defer tx.Rollback()
	var f File
	err = tx.QueryRowContext(ctx, `
	 SELECT f.file_name,f.mime,f.data FROM shared_files f
	 WHERE f.center=$1 AND f.id=$4 AND `+visibleSQL, center, a.ID, a.Manage, id).Scan(&f.Name, &f.Mime, &f.Data)
	if errors.Is(err, sql.ErrNoRows) {
		return File{}, NotFound
	}
	return f, err
}
