package main

import (
	"arezo/internal/attempts"
	"arezo/internal/backup"
	"arezo/internal/marking"
	"arezo/internal/mobile"
	"arezo/internal/notifications"
	"arezo/internal/questionword"
	"arezo/internal/tasks"
	"context"
	"database/sql"
	"log"
	"os"
	"os/signal"
	"syscall"
	"time"

	_ "github.com/lib/pq"
)

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGTERM, os.Interrupt)
	defer stop()
	db, err := sql.Open("postgres", os.Getenv("DATABASE_URL"))
	if err != nil {
		log.Fatal(err)
	}
	defer db.Close()
	db.SetMaxOpenConns(4)
	db.SetMaxIdleConns(2)
	db.SetConnMaxIdleTime(5 * time.Minute)
	interval, err := time.ParseDuration(os.Getenv("SESSION_CLEANUP_INTERVAL"))
	if err != nil || interval <= 0 {
		log.Fatal("invalid SESSION_CLEANUP_INTERVAL")
	}
	sms, err := mobile.New(db, os.Getenv("SMS_MASTER_KEY"), "", os.Getenv("SMS_LOCAL") == "true")
	if err != nil {
		log.Fatal(err)
	}
	push, err := notifications.PushFromEnv()
	if err != nil {
		log.Fatal(err)
	}
	backupSvc := backup.FromEnv(db)
	go func() {
		t := time.NewTicker(time.Minute)
		defer t.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-t.C:
				if e := backupSvc.Tick(ctx); e != nil && ctx.Err() == nil {
					log.Print("Automatic backup failed: ", e)
				}
			}
		}
	}()
	go func() {
		poll := time.NewTicker(time.Second)
		defer poll.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-poll.C:
				if e := (attempts.Store{DB: db}).Expire(ctx); e != nil && ctx.Err() == nil {
					log.Print("Attempt expiry failed")
				}
				if e := (marking.Store{DB: db}).Tick(ctx); e != nil && ctx.Err() == nil {
					log.Print("Marking queue unavailable")
				}
				if e := (tasks.Store{DB: db}).Overdue(ctx); e != nil && ctx.Err() == nil {
					log.Print("Task deadlines unavailable")
				}
				if e := (notifications.Store{DB: db, Sender: sms, Push: push}).Tick(ctx); e != nil && ctx.Err() == nil {
					log.Print("Notification queue unavailable")
				}
				if e := sms.Dispatch(ctx); e != nil && ctx.Err() == nil {
					log.Print("SMS queue unavailable")
				}
			}
		}
	}()
	ticker := time.NewTicker(interval)
	defer ticker.Stop()
	for {
		if _, err = db.ExecContext(ctx, "DELETE FROM sessions WHERE expires_at<=now()"); err != nil && ctx.Err() == nil {
			log.Print(err)
		}
		if e := (questionword.Store{DB: db}).Cleanup(ctx); e != nil && ctx.Err() == nil {
			log.Print("Word staging cleanup failed")
		}
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}
