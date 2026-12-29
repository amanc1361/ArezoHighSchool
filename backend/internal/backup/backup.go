// Package backup creates, lists, downloads, deletes and restores full
// system backups: a PostgreSQL custom-format dump (pg_dump) plus every
// uploaded file extracted from the database (shared educational files, site
// media and profile avatars), packed into one .tar.gz archive with a
// manifest and SHA-256 checksums, encrypted with chunked AES-256-GCM
// (see crypto.go) under a key derived from SMS_MASTER_KEY. Old unencrypted
// archives remain restorable, with a warning. Uploaded files live in the database as
// bytea, so the dump alone already contains them; the extracted copies make
// the archive usable even without restoring the database.
package backup

import (
	"archive/tar"
	"compress/gzip"
	"context"
	"crypto/cipher"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"sync"
	"time"
)

const Permission = "system.backup"

var (
	Invalid  = errors.New("اطلاعات پشتیبان معتبر نیست.")
	NotFound = errors.New("این فایل پشتیبان پیدا نشد.")
	Busy     = errors.New("یک عملیات پشتیبان‌گیری یا بازیابی در حال انجام است؛ کمی صبر کنید.")
)

// Failure is an operational error whose Persian message is safe and useful
// to show to the system manager (the wrapped cause is only logged).
type Failure struct {
	Msg string
	Err error
}

func (e *Failure) Error() string       { return e.Msg }
func (e *Failure) Unwrap() error       { return e.Err }
func fail(msg string, err error) error { return &Failure{Msg: msg, Err: err} }

// wrapErr turns low-level filesystem/tool errors into clear Persian guidance.
func wrapErr(err error) error {
	if err == nil {
		return nil
	}
	var f *Failure
	if errors.As(err, &f) || errors.Is(err, Invalid) || errors.Is(err, NotFound) || errors.Is(err, Busy) {
		return err
	}
	switch {
	case errors.Is(err, os.ErrPermission):
		return fail("پوشهٔ پشتیبان روی سرور قابل نوشتن نیست؛ مجوز والیوم پشتیبان را بررسی کنید و سرویس api را دوباره بسازید.", err)
	case strings.Contains(err.Error(), "no space left"):
		return fail("فضای دیسک سرور برای ساخت پشتیبان کافی نیست؛ فضا آزاد کنید و دوباره تلاش کنید.", err)
	case errors.Is(err, exec.ErrNotFound):
		return fail("ابزار pg_dump روی سرور پیدا نشد؛ ایمیج api باید با postgresql-client دوباره ساخته شود.", err)
	default:
		return fail("ساخت پشتیبان انجام نشد؛ جزئیات خطا در لاگ سرویس api ثبت شد.", err)
	}
}

// Status reports whether backups can actually be created on this server.
type Status struct {
	Ready       bool   `json:"ready"`
	Dir         string `json:"dir"`
	Writable    bool   `json:"writable"`
	DumpTool    bool   `json:"dumpTool"`
	RestoreTool bool   `json:"restoreTool"`
	// Encryption reports whether SMS_MASTER_KEY is usable, so new backups
	// can be encrypted (and encrypted ones restored).
	Encryption bool   `json:"encryption"`
	Message    string `json:"message,omitempty"`
}

func (s *Service) Status() Status {
	st := Status{Dir: s.Dir}
	if err := s.ensureDir(); err == nil {
		probe := filepath.Join(s.Dir, ".write-probe")
		if f, err := os.OpenFile(probe, os.O_CREATE|os.O_WRONLY, 0o600); err == nil {
			f.Close()
			os.Remove(probe)
			st.Writable = true
		}
	}
	_, derr := exec.LookPath(s.DumpBin)
	st.DumpTool = derr == nil
	_, rerr := exec.LookPath(s.RestoreBin)
	st.RestoreTool = rerr == nil
	st.Encryption = s.encryptionReady()
	st.Ready = st.Writable && st.DumpTool && st.RestoreTool && st.Encryption
	if !st.Ready {
		switch {
		case !st.Writable:
			st.Message = "پوشهٔ پشتیبان روی سرور قابل نوشتن نیست؛ والیوم backups و مجوز آن را بررسی کنید."
		case !st.DumpTool || !st.RestoreTool:
			st.Message = "ابزار pg_dump/pg_restore در ایمیج api نیست؛ ایمیج را دوباره بسازید."
		case !st.Encryption:
			st.Message = "کلید اصلی (SMS_MASTER_KEY) تنظیم نیست یا معتبر نیست؛ پشتیبان رمزنگاری‌شده ساخته نمی‌شود. همان کلید همیشگی را در .env نگه دارید؛ بدون آن پشتیبان‌های رمزنگاری‌شده قابل بازیابی نیستند."
		}
	}
	return st
}

var nameRe = regexp.MustCompile(`^arezo-backup-[0-9]{8}-[0-9]{6}(-[0-9]+)?\.tar\.gz$`)

type Meta struct {
	Name       string    `json:"name"`
	Kind       string    `json:"kind"` // manual | auto | pre-restore | uploaded
	CreatedAt  time.Time `json:"createdAt"`
	CreatedBy  string    `json:"createdBy"`
	Size       int64     `json:"size"`
	SHA256     string    `json:"sha256"`
	Database   int64     `json:"databaseSize"`
	Files      int       `json:"filesCount"`
	FilesSize  int64     `json:"filesSize"`
	AppVersion string    `json:"appVersion,omitempty"`
	// Encrypted is sniffed from the file itself, not trusted from metadata.
	Encrypted bool `json:"encrypted"`
	// Warning is set for old unencrypted backups (upload/restore).
	Warning string `json:"warning,omitempty"`
}

type Settings struct {
	Enabled   bool `json:"enabled"`
	Hour      int  `json:"hour"`      // local hour (Asia/Tehran) for the daily backup
	Retention int  `json:"retention"` // keep this many newest backups
}

type Service struct {
	DB          *sql.DB
	DatabaseURL string
	Dir         string
	// DumpBin / RestoreBin allow tests to substitute fake tools.
	DumpBin    string
	RestoreBin string
	// masterKey is the raw SMS_MASTER_KEY (32 bytes); backup encryption
	// derives its own key from it (crypto.go).
	masterKey []byte
	mu        sync.Mutex
}

func FromEnv(db *sql.DB) *Service {
	dir := os.Getenv("BACKUP_DIR")
	if dir == "" {
		dir = "/var/backups/arezo"
	}
	dump, restore := "pg_dump", "pg_restore"
	if _, err := exec.LookPath(dump); err != nil {
		for _, cand := range []string{"pg_dump16", "/usr/libexec/postgresql16/pg_dump", "/usr/lib/postgresql/16/bin/pg_dump"} {
			if _, err := exec.LookPath(cand); err == nil {
				dump = cand
				break
			}
		}
	}
	if _, err := exec.LookPath(restore); err != nil {
		for _, cand := range []string{"pg_restore16", "/usr/libexec/postgresql16/pg_restore", "/usr/lib/postgresql/16/bin/pg_restore"} {
			if _, err := exec.LookPath(cand); err == nil {
				restore = cand
				break
			}
		}
	}
	svc := &Service{DB: db, DatabaseURL: os.Getenv("DATABASE_URL"), Dir: dir, DumpBin: dump, RestoreBin: restore}
	// Same master key/env pattern as mobile and onlineclass. An absent or
	// invalid key does not stop the service: Status/Create/Restore report
	// it in Persian and no unencrypted backup is silently created.
	if key, err := parseMasterKey(os.Getenv("SMS_MASTER_KEY")); err == nil {
		svc.masterKey = key
	}
	return svc
}

func (s *Service) ensureDir() error { return os.MkdirAll(s.Dir, 0o750) }

// pgCommand builds a pg_dump/pg_restore invocation for s.DatabaseURL.
//
// The connection settings are passed as separate PG* environment variables.
// Putting the whole URI in PGDATABASE does NOT work: libpq treats the value
// of PGDATABASE as a plain database name and never expands a URI there
// (unlike a --dbname argument), so pg_dump tried to connect to a database
// literally named "postgres://..." on the default socket and failed.
func (s *Service) pgCommand(ctx context.Context, bin string, args ...string) *exec.Cmd {
	env, ok := pgEnv(s.DatabaseURL)
	if strings.Contains(filepath.Base(bin), "pg_restore") {
		// pg_restore refuses to run without an explicit -d/--dbname,
		// even when PGDATABASE is set.
		dbname := s.DatabaseURL
		for _, kv := range env {
			if strings.HasPrefix(kv, "PGDATABASE=") {
				dbname = strings.TrimPrefix(kv, "PGDATABASE=")
			}
		}
		if dbname != "" {
			args = append([]string{"--dbname=" + dbname}, args...)
		}
	}
	if !ok && s.DatabaseURL != "" && !strings.Contains(filepath.Base(bin), "pg_restore") {
		// Unparseable here: let libpq expand it via --dbname instead.
		args = append([]string{"--dbname=" + s.DatabaseURL}, args...)
	}
	cmd := exec.CommandContext(ctx, bin, args...)
	cmd.Env = env
	return cmd
}

// pgEnv parses a postgres:// URI or keyword/value DSN into PG* variables.
func pgEnv(databaseURL string) ([]string, bool) {
	// Start from the process environment without stale PG* settings.
	var env []string
	for _, kv := range os.Environ() {
		if !strings.HasPrefix(kv, "PG") {
			env = append(env, kv)
		}
	}
	env = append(env, "PGCONNECT_TIMEOUT=15")
	set := func(key, value string) {
		if value != "" {
			env = append(env, key+"="+value)
		}
	}
	if strings.Contains(databaseURL, "://") {
		u, err := url.Parse(databaseURL)
		if err != nil || u.Host == "" {
			return env, false
		}
		set("PGHOST", u.Hostname())
		set("PGPORT", u.Port())
		if u.User != nil {
			set("PGUSER", u.User.Username())
			if pw, ok := u.User.Password(); ok {
				set("PGPASSWORD", pw)
			}
		}
		set("PGDATABASE", strings.TrimPrefix(u.Path, "/"))
		q := u.Query()
		set("PGSSLMODE", q.Get("sslmode"))
		if q.Get("connect_timeout") != "" {
			env = append(env, "PGCONNECT_TIMEOUT="+q.Get("connect_timeout"))
		}
		return env, true
	}
	// Keyword/value DSN, e.g. host=db user=arezo password=... dbname=arezo.
	fields := map[string]string{}
	rest := strings.TrimSpace(databaseURL)
	for rest != "" {
		eq := strings.Index(rest, "=")
		if eq < 0 {
			return env, false
		}
		key := strings.TrimSpace(rest[:eq])
		rest = strings.TrimSpace(rest[eq+1:])
		var value string
		if strings.HasPrefix(rest, "'") {
			end := 1
			for end < len(rest) {
				if rest[end] == '\\' {
					end += 2
					continue
				}
				if rest[end] == '\'' {
					break
				}
				end++
			}
			if end >= len(rest) {
				return env, false
			}
			value = strings.NewReplacer(`\'`, "'", `\\`, `\`).Replace(rest[1:end])
			rest = strings.TrimSpace(rest[end+1:])
		} else if i := strings.IndexAny(rest, " \t"); i >= 0 {
			value, rest = rest[:i], strings.TrimSpace(rest[i:])
		} else {
			value, rest = rest, ""
		}
		fields[key] = value
	}
	if len(fields) == 0 {
		return env, false
	}
	set("PGHOST", fields["host"])
	set("PGPORT", fields["port"])
	set("PGUSER", fields["user"])
	set("PGPASSWORD", fields["password"])
	set("PGDATABASE", fields["dbname"])
	set("PGSSLMODE", fields["sslmode"])
	return env, true
}

// toolFailure turns pg_dump/pg_restore output into a Persian message that
// includes the exact cause (with any password/URL scrubbed) for the manager.
func (s *Service) toolFailure(tool string, out []byte, err error) error {
	detail := strings.TrimSpace(string(out))
	if s.DatabaseURL != "" {
		detail = strings.ReplaceAll(detail, s.DatabaseURL, "…")
		if u, perr := url.Parse(s.DatabaseURL); perr == nil && u.User != nil {
			if pw, ok := u.User.Password(); ok && pw != "" {
				detail = strings.ReplaceAll(detail, pw, "…")
			}
		}
	}
	if len(detail) > 500 {
		detail = detail[len(detail)-500:]
	}
	msg := "گرفتن خروجی از دیتابیس (pg_dump) ناموفق بود."
	if tool == "pg_restore" {
		msg = "بازیابی دیتابیس (pg_restore) ناموفق بود."
	}
	if detail != "" {
		msg += " علت دقیق: " + detail
	}
	return fail(msg, fmt.Errorf("%s failed: %v: %s", tool, err, detail))
}

func (s *Service) lock() (func(), error) {
	if !s.mu.TryLock() {
		return nil, Busy
	}
	if err := s.ensureDir(); err != nil {
		s.mu.Unlock()
		return nil, err
	}
	// Cross-process lock (api + worker + CLI share the volume).
	f, err := os.OpenFile(filepath.Join(s.Dir, ".lock"), os.O_CREATE|os.O_RDWR, 0o600)
	if err != nil {
		s.mu.Unlock()
		return nil, err
	}
	if err := tryFlock(f); err != nil {
		f.Close()
		s.mu.Unlock()
		return nil, Busy
	}
	return func() { flockUnlock(f); f.Close(); s.mu.Unlock() }, nil
}

// Create builds a new backup archive and prunes old ones beyond retention.
func (s *Service) Create(ctx context.Context, kind, by string) (Meta, error) {
	unlock, err := s.lock()
	if err != nil {
		return Meta{}, err
	}
	defer unlock()
	meta, err := s.createLocked(ctx, kind, by)
	return meta, wrapErr(err)
}

func (s *Service) createLocked(ctx context.Context, kind, by string) (Meta, error) {
	gcm, err := s.backupAEAD()
	if err != nil {
		return Meta{}, err // never fall back to an unencrypted backup
	}
	tmp, err := os.MkdirTemp(s.Dir, ".tmp-")
	if err != nil {
		return Meta{}, err
	}
	defer os.RemoveAll(tmp)

	dumpPath := filepath.Join(tmp, "database.dump")
	cmd := s.pgCommand(ctx, s.DumpBin, "-Fc", "--no-owner", "--no-privileges", "-f", dumpPath)
	if out, err := cmd.CombinedOutput(); err != nil {
		return Meta{}, s.toolFailure("pg_dump", out, err)
	}
	dumpInfo, err := os.Stat(dumpPath)
	if err != nil || dumpInfo.Size() == 0 {
		return Meta{}, errors.New("خروجی دیتابیس خالی بود؛ پشتیبان ساخته نشد.")
	}

	filesDir := filepath.Join(tmp, "files")
	files, filesSize, err := s.extractFiles(ctx, filesDir)
	if err != nil {
		return Meta{}, err
	}

	now := time.Now().UTC()
	meta := Meta{Kind: kind, CreatedAt: now, CreatedBy: by, Database: dumpInfo.Size(), Files: files, FilesSize: filesSize, Encrypted: true}
	meta.Name = "arezo-backup-" + now.Format("20060102-150405") + ".tar.gz"
	for i := 1; ; i++ {
		if _, err := os.Stat(filepath.Join(s.Dir, meta.Name)); os.IsNotExist(err) {
			break
		}
		meta.Name = fmt.Sprintf("arezo-backup-%s-%d.tar.gz", now.Format("20060102-150405"), i)
	}

	manifest, _ := json.MarshalIndent(map[string]any{
		"app": "ArezoHighSchool", "createdAt": now, "kind": kind, "createdBy": by,
		"database":   "database.dump (PostgreSQL custom format, restore with pg_restore)",
		"files":      "files/ contains uploaded files extracted from the database; they are also inside database.dump",
		"filesCount": files, "filesSize": filesSize,
		"encrypted":  true,
		"encryption": "AES-256-GCM chunked (Arezo backup format v1), key derived from SMS_MASTER_KEY; restore through the admin panel or arezo-backup CLI with the same master key",
	}, "", "  ")

	archivePath := filepath.Join(s.Dir, meta.Name+".partial")
	if err := writeEncryptedArchive(archivePath, tmp, manifest, gcm); err != nil {
		os.Remove(archivePath)
		return Meta{}, err
	}
	sum, size, err := hashFile(archivePath)
	if err != nil {
		os.Remove(archivePath)
		return Meta{}, err
	}
	meta.SHA256, meta.Size = sum, size
	if err := os.Rename(archivePath, filepath.Join(s.Dir, meta.Name)); err != nil {
		return Meta{}, err
	}
	if err := s.writeMeta(meta); err != nil {
		return Meta{}, err
	}
	s.prune(ctx)
	return meta, nil
}

// extractFiles writes uploaded blobs out of the database. Missing tables
// (older schema) are skipped rather than failing the whole backup.
func (s *Service) extractFiles(ctx context.Context, dir string) (int, int64, error) {
	if s.DB == nil {
		return 0, 0, nil
	}
	queries := []struct{ sub, sql string }{
		{"shared-files", `SELECT center||'/'||id::text||'-'||file_name, data FROM shared_files`},
		{"site-media", `SELECT id::text||CASE mime WHEN 'image/png' THEN '.png' WHEN 'image/jpeg' THEN '.jpg' WHEN 'image/webp' THEN '.webp' WHEN 'video/mp4' THEN '.mp4' WHEN 'video/webm' THEN '.webm' ELSE '.bin' END, data FROM site_media`},
		{"avatars", `SELECT id::text||'-'||username||CASE avatar_type WHEN 'image/png' THEN '.png' WHEN 'image/jpeg' THEN '.jpg' ELSE '.webp' END, avatar FROM accounts WHERE avatar IS NOT NULL`},
		{"learning-files", `SELECT center||'/'||id::text||'-'||name, data FROM learning_files`},
	}
	count := 0
	var total int64
	for _, q := range queries {
		rows, err := s.DB.QueryContext(ctx, q.sql)
		if err != nil {
			continue // table may not exist on an older schema
		}
		for rows.Next() {
			var name string
			var data []byte
			if err := rows.Scan(&name, &data); err != nil {
				rows.Close()
				return count, total, err
			}
			// A newline in a file name would corrupt SHA256SUMS and make
			// the backup unrestorable; the dump keeps the real name.
			name = strings.NewReplacer("\n", "_", "\r", "_").Replace(name)
			clean := filepath.Clean("/" + name)
			path := filepath.Join(dir, q.sub, clean)
			if err := os.MkdirAll(filepath.Dir(path), 0o750); err != nil {
				rows.Close()
				return count, total, err
			}
			if err := os.WriteFile(path, data, 0o640); err != nil {
				rows.Close()
				return count, total, err
			}
			count++
			total += int64(len(data))
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return count, total, err
		}
	}
	return count, total, nil
}

// writeEncryptedArchive streams tar.gz -> AES-GCM -> file (0600), so the
// plaintext archive never touches disk.
func writeEncryptedArchive(path, srcDir string, manifest []byte, gcm cipher.AEAD) error {
	f, err := os.OpenFile(path, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o600)
	if err != nil {
		return err
	}
	enc, err := newEncryptWriter(f, gcm, encChunkSize)
	if err != nil {
		f.Close()
		return err
	}
	if err := writeArchive(enc, srcDir, manifest); err != nil {
		f.Close()
		return err
	}
	if err := enc.Close(); err != nil {
		f.Close()
		return err
	}
	if err := f.Sync(); err != nil {
		f.Close()
		return err
	}
	return f.Close()
}

func writeArchive(out io.Writer, srcDir string, manifest []byte) error {
	gz := gzip.NewWriter(out)
	tw := tar.NewWriter(gz)
	sums := map[string]string{}
	add := func(name string, data []byte) error {
		if err := tw.WriteHeader(&tar.Header{Name: name, Mode: 0o640, Size: int64(len(data)), ModTime: time.Now()}); err != nil {
			return err
		}
		_, err := tw.Write(data)
		if err == nil {
			h := sha256.Sum256(data)
			sums[name] = hex.EncodeToString(h[:])
		}
		return err
	}
	addFile := func(name, disk string) error {
		info, err := os.Stat(disk)
		if err != nil {
			return err
		}
		if err := tw.WriteHeader(&tar.Header{Name: name, Mode: 0o640, Size: info.Size(), ModTime: info.ModTime()}); err != nil {
			return err
		}
		r, err := os.Open(disk)
		if err != nil {
			return err
		}
		defer r.Close()
		h := sha256.New()
		_, err = io.Copy(io.MultiWriter(tw, h), r)
		if err == nil {
			sums[name] = hex.EncodeToString(h.Sum(nil))
		}
		return err
	}
	if err := add("manifest.json", manifest); err != nil {
		return err
	}
	if err := addFile("database.dump", filepath.Join(srcDir, "database.dump")); err != nil {
		return err
	}
	filesRoot := filepath.Join(srcDir, "files")
	if _, err := os.Stat(filesRoot); err == nil {
		err = filepath.Walk(filesRoot, func(p string, info os.FileInfo, err error) error {
			if err != nil || info.IsDir() {
				return err
			}
			rel, _ := filepath.Rel(srcDir, p)
			return addFile(filepath.ToSlash(rel), p)
		})
		if err != nil {
			return err
		}
	}
	var lines []string
	for name, sum := range sums {
		lines = append(lines, sum+"  "+name)
	}
	sort.Strings(lines)
	if err := add("SHA256SUMS", []byte(strings.Join(lines, "\n")+"\n")); err != nil {
		return err
	}
	if err := tw.Close(); err != nil {
		return err
	}
	return gz.Close()
}

func hashFile(path string) (string, int64, error) {
	f, err := os.Open(path)
	if err != nil {
		return "", 0, err
	}
	defer f.Close()
	h := sha256.New()
	n, err := io.Copy(h, f)
	return hex.EncodeToString(h.Sum(nil)), n, err
}

func (s *Service) metaPath(name string) string { return filepath.Join(s.Dir, name+".meta.json") }

func (s *Service) writeMeta(m Meta) error {
	data, _ := json.MarshalIndent(m, "", "  ")
	return os.WriteFile(s.metaPath(m.Name), data, 0o640)
}

func (s *Service) List() ([]Meta, error) {
	if err := s.ensureDir(); err != nil {
		return nil, err
	}
	entries, err := os.ReadDir(s.Dir)
	if err != nil {
		return nil, err
	}
	var out []Meta
	for _, e := range entries {
		if e.IsDir() || !nameRe.MatchString(e.Name()) {
			continue
		}
		m := Meta{Name: e.Name(), Kind: "manual"}
		if data, err := os.ReadFile(s.metaPath(e.Name())); err == nil {
			_ = json.Unmarshal(data, &m)
			m.Name = e.Name()
		}
		if info, err := e.Info(); err == nil {
			m.Size = info.Size()
			if m.CreatedAt.IsZero() {
				m.CreatedAt = info.ModTime()
			}
		}
		m.Encrypted = isEncryptedFile(filepath.Join(s.Dir, e.Name()))
		if !m.Encrypted {
			m.Warning = LegacyWarning
		} else {
			m.Warning = ""
		}
		out = append(out, m)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].CreatedAt.After(out[j].CreatedAt) })
	if out == nil {
		out = []Meta{}
	}
	return out, nil
}

func (s *Service) path(name string) (string, error) {
	if !nameRe.MatchString(name) {
		return "", NotFound
	}
	p := filepath.Join(s.Dir, name)
	if _, err := os.Stat(p); err != nil {
		return "", NotFound
	}
	return p, nil
}

func (s *Service) Open(name string) (*os.File, Meta, error) {
	p, err := s.path(name)
	if err != nil {
		return nil, Meta{}, err
	}
	f, err := os.Open(p)
	if err != nil {
		return nil, Meta{}, err
	}
	m := Meta{Name: name}
	if data, err := os.ReadFile(s.metaPath(name)); err == nil {
		_ = json.Unmarshal(data, &m)
	}
	if info, err := f.Stat(); err == nil {
		m.Size = info.Size()
	}
	m.Encrypted = isEncryptedFile(p)
	if !m.Encrypted {
		m.Warning = LegacyWarning
	} else {
		m.Warning = ""
	}
	return f, m, nil
}

func (s *Service) Delete(name string) error {
	p, err := s.path(name)
	if err != nil {
		return err
	}
	if err := os.Remove(p); err != nil {
		return err
	}
	os.Remove(s.metaPath(name))
	return nil
}

// Upload stores an externally supplied archive after verifying it fully:
// encrypted archives are authenticated/decrypted chunk by chunk and every
// file is checked against SHA256SUMS; old unencrypted archives are accepted
// with LegacyWarning recorded in their metadata.
func (s *Service) Upload(ctx context.Context, r io.Reader, by string) (Meta, error) {
	unlock, err := s.lock()
	if err != nil {
		return Meta{}, err
	}
	defer unlock()
	now := time.Now().UTC()
	meta := Meta{Kind: "uploaded", CreatedAt: now, CreatedBy: by}
	meta.Name = "arezo-backup-" + now.Format("20060102-150405") + ".tar.gz"
	for i := 1; ; i++ {
		if _, err := os.Stat(filepath.Join(s.Dir, meta.Name)); os.IsNotExist(err) {
			break
		}
		meta.Name = fmt.Sprintf("arezo-backup-%s-%d.tar.gz", now.Format("20060102-150405"), i)
	}
	tmp := filepath.Join(s.Dir, meta.Name+".partial")
	f, err := os.OpenFile(tmp, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o600)
	if err != nil {
		return Meta{}, err
	}
	h := sha256.New()
	n, err := io.Copy(io.MultiWriter(f, h), io.LimitReader(r, 2<<30))
	f.Close()
	if err != nil || n == 0 {
		os.Remove(tmp)
		return Meta{}, Invalid
	}
	verified, err := s.verifyArchive(tmp)
	if err != nil {
		os.Remove(tmp)
		var failure *Failure
		if errors.Is(err, Integrity) || errors.As(err, &failure) {
			return Meta{}, err
		}
		return Meta{}, Invalid
	}
	os.RemoveAll(verified.dir)
	meta.Encrypted, meta.Warning = verified.encrypted, verified.warning
	meta.SHA256, meta.Size = hex.EncodeToString(h.Sum(nil)), n
	if err := os.Rename(tmp, filepath.Join(s.Dir, meta.Name)); err != nil {
		return Meta{}, err
	}
	if err := s.writeMeta(meta); err != nil {
		return Meta{}, err
	}
	return meta, nil
}

type verifiedArchive struct {
	dir       string // temp dir holding database.dump; caller removes it
	encrypted bool
	warning   string // LegacyWarning for old unencrypted archives
}

// verifyArchive authenticates and checks an archive end to end before any
// restore: AES-GCM tags on every chunk (encrypted archives), gzip/tar
// structure, SHA-256 of every file against SHA256SUMS, no duplicate or
// unexpected entries, and no trailing/truncated data. It returns the
// extracted database.dump inside a temp dir the caller must remove.
// Old unencrypted archives are verified the same way minus decryption and
// carry LegacyWarning; one without SHA256SUMS is still accepted (as before)
// with an extra warning, unless it claims to be encrypted.
func (s *Service) verifyArchive(path string) (verifiedArchive, error) {
	plain, encrypted, warning, err := s.openArchive(path)
	if err != nil {
		return verifiedArchive{}, err
	}
	defer plain.Close()
	gz, err := gzip.NewReader(plain)
	if err != nil {
		if errors.Is(err, Integrity) {
			return verifiedArchive{}, Integrity
		}
		if encrypted {
			return verifiedArchive{}, Integrity
		}
		return verifiedArchive{}, Invalid
	}
	tmp, err := os.MkdirTemp("", "arezo-restore-")
	if err != nil {
		return verifiedArchive{}, err
	}
	fail := func(err error) (verifiedArchive, error) {
		os.RemoveAll(tmp)
		return verifiedArchive{}, err
	}
	tr := tar.NewReader(gz)
	sums := map[string]string{}
	found := map[string]string{}
	for {
		hdr, err := tr.Next()
		if err == io.EOF {
			break
		}
		if err != nil {
			if errors.Is(err, Integrity) {
				return fail(Integrity)
			}
			return fail(Invalid)
		}
		name := filepath.ToSlash(filepath.Clean("/" + hdr.Name))[1:]
		if hdr.Typeflag == tar.TypeDir {
			continue
		}
		if hdr.Typeflag != tar.TypeReg || name == "" {
			return fail(Invalid)
		}
		if _, dup := found[name]; dup {
			return fail(Invalid)
		}
		if name == "SHA256SUMS" {
			data, err := io.ReadAll(io.LimitReader(tr, 1<<20))
			if err != nil {
				if errors.Is(err, Integrity) {
					return fail(Integrity)
				}
				return fail(Invalid)
			}
			for _, line := range strings.Split(string(data), "\n") {
				if parts := strings.SplitN(line, "  ", 2); len(parts) == 2 && len(parts[0]) == 64 {
					sums[parts[1]] = parts[0]
				}
			}
			found[name] = ""
			continue
		}
		h := sha256.New()
		var w io.Writer = h
		var out *os.File
		if name == "database.dump" || name == "manifest.json" {
			out, err = os.OpenFile(filepath.Join(tmp, name), os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o600)
			if err != nil {
				return fail(err)
			}
			w = io.MultiWriter(out, h)
		}
		_, copyErr := io.Copy(w, tr)
		if out != nil {
			out.Close()
		}
		if copyErr != nil {
			if errors.Is(copyErr, Integrity) {
				return fail(Integrity)
			}
			return fail(Invalid)
		}
		found[name] = hex.EncodeToString(h.Sum(nil))
	}
	// Drain to the very end: forces the gzip CRC, the mandatory final
	// GCM record and the no-trailing-garbage check.
	if _, err := io.Copy(io.Discard, gz); err != nil {
		if errors.Is(err, Integrity) {
			return fail(Integrity)
		}
		return fail(Invalid)
	}
	if _, err := io.Copy(io.Discard, plain); err != nil {
		if errors.Is(err, Integrity) {
			return fail(Integrity)
		}
		return fail(Invalid)
	}
	if _, ok := found["database.dump"]; !ok {
		return fail(Invalid)
	}
	if len(sums) == 0 {
		if encrypted {
			return fail(Integrity)
		}
		warning += " این پشتیبان چک‌سام داخلی (SHA256SUMS) هم ندارد، پس یکپارچگی فایل‌هایش قابل تأیید نیست."
	} else {
		for name, sum := range found {
			if name == "SHA256SUMS" {
				continue
			}
			if want, ok := sums[name]; !ok || want != sum {
				return fail(Integrity)
			}
		}
		for name := range sums {
			if _, ok := found[name]; !ok {
				return fail(Integrity)
			}
		}
	}
	return verifiedArchive{dir: tmp, encrypted: encrypted, warning: warning}, nil
}

// RestoreOutcome reports the pre-restore safety backup plus whether the
// restored archive was encrypted and any legacy warning to show the manager.
type RestoreOutcome struct {
	Safety    Meta   `json:"safetyBackupMeta"`
	Encrypted bool   `json:"encrypted"`
	Warning   string `json:"warning,omitempty"`
}

// Restore verifies the archive's integrity first (AES-GCM authentication
// and SHA256SUMS; a tampered/corrupt/wrong-key archive restores nothing),
// takes a safety backup of the current state, then restores the database
// (which also restores all uploaded files). Old unencrypted archives are
// restored with a warning in the outcome.
func (s *Service) Restore(ctx context.Context, name, by string) (RestoreOutcome, error) {
	unlock, err := s.lock()
	if err != nil {
		return RestoreOutcome{}, err
	}
	defer unlock()
	p, err := s.path(name)
	if err != nil {
		return RestoreOutcome{}, err
	}
	if data, err := os.ReadFile(s.metaPath(name)); err == nil {
		var m Meta
		if json.Unmarshal(data, &m) == nil && m.SHA256 != "" {
			sum, _, err := hashFile(p)
			if err != nil || sum != m.SHA256 {
				return RestoreOutcome{}, Integrity
			}
		}
	}
	verified, err := s.verifyArchive(p)
	if err != nil {
		return RestoreOutcome{}, err
	}
	defer os.RemoveAll(verified.dir)
	outcome := RestoreOutcome{Encrypted: verified.encrypted, Warning: verified.warning}
	safety, err := s.createLocked(ctx, "pre-restore", by)
	if err != nil {
		return outcome, fmt.Errorf("safety backup failed, restore aborted: %w", err)
	}
	outcome.Safety = safety
	if s.DB != nil {
		// Free locks held by other connections; pools reconnect afterwards.
		_, _ = s.DB.ExecContext(ctx, `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid()`)
	}
	cmd := s.pgCommand(ctx, s.RestoreBin, "--clean", "--if-exists", "--no-owner", "--no-privileges",
		"--single-transaction", filepath.Join(verified.dir, "database.dump"))
	if out, err := cmd.CombinedOutput(); err != nil {
		return outcome, s.toolFailure("pg_restore", out, err)
	}
	return outcome, nil
}

func (s *Service) GetSettings(ctx context.Context) Settings {
	st := Settings{Enabled: true, Hour: 2, Retention: 14}
	if s.DB == nil {
		return st
	}
	_ = s.DB.QueryRowContext(ctx, `SELECT enabled,hour,retention FROM backup_settings WHERE singleton`).Scan(&st.Enabled, &st.Hour, &st.Retention)
	return st
}

func (s *Service) SaveSettings(ctx context.Context, st Settings) error {
	if st.Hour < 0 || st.Hour > 23 || st.Retention < 1 || st.Retention > 365 {
		return Invalid
	}
	_, err := s.DB.ExecContext(ctx, `INSERT INTO backup_settings(singleton,enabled,hour,retention) VALUES(true,$1,$2,$3)
		ON CONFLICT(singleton) DO UPDATE SET enabled=EXCLUDED.enabled,hour=EXCLUDED.hour,retention=EXCLUDED.retention,updated_at=now()`,
		st.Enabled, st.Hour, st.Retention)
	return err
}

func (s *Service) prune(ctx context.Context) {
	st := s.GetSettings(ctx)
	list, err := s.List()
	if err != nil || len(list) <= st.Retention {
		return
	}
	for _, m := range list[st.Retention:] {
		_ = s.Delete(m.Name)
	}
}

// Tick is called by the worker: creates the daily automatic backup when due.
func (s *Service) Tick(ctx context.Context) error {
	st := s.GetSettings(ctx)
	if !st.Enabled {
		return nil
	}
	loc, err := time.LoadLocation("Asia/Tehran")
	if err != nil {
		loc = time.UTC
	}
	now := time.Now().In(loc)
	if now.Hour() < st.Hour {
		return nil
	}
	list, err := s.List()
	if err != nil {
		return err
	}
	for _, m := range list {
		if m.Kind == "auto" && m.CreatedAt.In(loc).Format("2006-01-02") == now.Format("2006-01-02") {
			return nil
		}
	}
	_, err = s.Create(ctx, "auto", "سامانه")
	if errors.Is(err, Busy) {
		return nil
	}
	return err
}
