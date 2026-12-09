package main

import (
	"arezo/internal/mobile"
	"arezo/internal/questionword"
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
	interval, err := time.ParseDuration(os.Getenv("SESSION_CLEANUP_INTERVAL"))
	if err != nil || interval <= 0 {
		log.Fatal("invalid SESSION_CLEANUP_INTERVAL")
	}
	sms, err := mobile.New(db, os.Getenv("SMS_MASTER_KEY"), "", os.Getenv("SMS_LOCAL") == "true")
	if err != nil {
		log.Fatal(err)
	}
	go func() {
		poll := time.NewTicker(time.Second)
		defer poll.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-poll.C:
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
