package httpapi

import (
	"arezo/internal/access"
	"arezo/internal/backup"
	"context"
	"crypto/sha256"
	"database/sql"
	"errors"
	"fmt"
	"log"
	"net/http"
	"strconv"
	"time"
)

// BackupRoutes serves /api/centers/{center}/backups for the system manager.
func BackupRoutes(base http.Handler, db *sql.DB, svc *backup.Service) http.Handler {
	mux := http.NewServeMux()
	mux.Handle("/", base)
	const root = "/api/centers/{center}/backups"
	handle := func(pattern string, run func(http.ResponseWriter, *http.Request, string) error) {
		mux.HandleFunc(pattern, func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Cache-Control", "private, no-store")
			w.Header().Set("X-Content-Type-Options", "nosniff")
			cookie, err := r.Cookie(cookieName)
			if err != nil {
				problem(w, 401, "ابتدا وارد مرکز شوید.")
				return
			}
			center := r.PathValue("center")
			username, err := backupAdmin(r, db, cookie.Value, center)
			if err != nil {
				if errors.Is(err, access.Denied) {
					problem(w, 403, "پشتیبان‌گیری فقط برای مدیر سامانه است.")
				} else {
					internal(w, err)
				}
				return
			}
			err = run(w, r, username)
			switch {
			case err == nil:
			case errors.Is(err, backup.NotFound):
				problem(w, 404, err.Error())
			case errors.Is(err, backup.Invalid), errors.Is(err, backup.Integrity):
				problem(w, 422, err.Error())
			case errors.Is(err, backup.Busy):
				problem(w, 409, err.Error())
			default:
				var f *backup.Failure
				if errors.As(err, &f) {
					log.Printf("backup: %v", f.Err)
					problem(w, 500, f.Msg)
				} else {
					internal(w, err)
				}
			}
		})
	}
	handle("GET "+root, func(w http.ResponseWriter, r *http.Request, _ string) error {
		list, err := svc.List()
		if err != nil {
			return err
		}
		output(w, 200, map[string]any{"items": list, "settings": svc.GetSettings(r.Context()), "status": svc.Status()})
		return nil
	})
	handle("POST "+root, func(w http.ResponseWriter, r *http.Request, user string) error {
		ctx, cancel := context.WithTimeout(context.WithoutCancel(r.Context()), 30*time.Minute)
		defer cancel()
		meta, err := svc.Create(ctx, "manual", user)
		if err == nil {
			output(w, 201, meta)
		}
		return err
	})
	handle("POST "+root+"/upload", func(w http.ResponseWriter, r *http.Request, user string) error {
		r.Body = http.MaxBytesReader(w, r.Body, 2<<30)
		if err := r.ParseMultipartForm(1 << 20); err != nil {
			return backup.Invalid
		}
		defer r.MultipartForm.RemoveAll()
		file, _, err := r.FormFile("file")
		if err != nil {
			return backup.Invalid
		}
		defer file.Close()
		meta, err := svc.Upload(r.Context(), file, user)
		if err == nil {
			output(w, 201, meta)
		}
		return err
	})
	handle("GET "+root+"/{name}", func(w http.ResponseWriter, r *http.Request, _ string) error {
		f, meta, err := svc.Open(r.PathValue("name"))
		if err != nil {
			return err
		}
		defer f.Close()
		if meta.Encrypted {
			// Not a plain gzip anymore: AES-GCM encrypted archive.
			w.Header().Set("Content-Type", "application/octet-stream")
		} else {
			w.Header().Set("Content-Type", "application/gzip")
		}
		w.Header().Set("Content-Disposition", fmt.Sprintf("attachment; filename=%q", meta.Name))
		w.Header().Set("Content-Length", strconv.FormatInt(meta.Size, 10))
		http.ServeContent(w, r, meta.Name, meta.CreatedAt, f)
		return nil
	})
	handle("DELETE "+root+"/{name}", func(w http.ResponseWriter, r *http.Request, _ string) error {
		if err := svc.Delete(r.PathValue("name")); err != nil {
			return err
		}
		w.WriteHeader(204)
		return nil
	})
	handle("POST "+root+"/{name}/restore", func(w http.ResponseWriter, r *http.Request, user string) error {
		var body struct {
			Confirm string `json:"confirm"`
		}
		if !decodeRecord(w, r, &body) || body.Confirm != "بازیابی" {
			return backup.Invalid
		}
		ctx, cancel := context.WithTimeout(context.WithoutCancel(r.Context()), 30*time.Minute)
		defer cancel()
		outcome, err := svc.Restore(ctx, r.PathValue("name"), user)
		if err == nil {
			output(w, 200, map[string]any{"ok": true, "safetyBackup": outcome.Safety.Name,
				"encrypted": outcome.Encrypted, "warning": outcome.Warning})
		}
		return err
	})
	handle("PUT "+root+"/settings", func(w http.ResponseWriter, r *http.Request, _ string) error {
		var st backup.Settings
		if !decodeRecord(w, r, &st) {
			return backup.Invalid
		}
		if err := svc.SaveSettings(r.Context(), st); err != nil {
			return err
		}
		output(w, 200, svc.GetSettings(r.Context()))
		return nil
	})
	return mux
}

func backupAdmin(r *http.Request, db *sql.DB, token, center string) (string, error) {
	hash := sha256.Sum256([]byte(token))
	var username string
	err := db.QueryRowContext(r.Context(), `SELECT a.username FROM sessions s
		JOIN memberships m USING(account_id,center) JOIN accounts a ON a.id=m.account_id
		WHERE s.token_hash=$1 AND s.center=$2 AND s.expires_at>now() AND m.active AND m.role='admin'
		AND EXISTS(SELECT FROM effective_permissions ep WHERE ep.account_id=m.account_id AND ep.center=m.center AND ep.code=$3)`,
		hash[:], center, backup.Permission).Scan(&username)
	if errors.Is(err, sql.ErrNoRows) {
		return "", access.Denied
	}
	return username, err
}
