package main

import (
	"arezo/internal/httpapi"
	"arezo/internal/identity"
	"arezo/internal/mobile"
	"arezo/internal/postgres"
	"arezo/internal/sitecontent"
	"context"
	"database/sql"
	_ "github.com/lib/pq"
	"log"
	"net/http"
	"os"
	"time"
)

func main() {
	db, err := sql.Open("postgres", os.Getenv("DATABASE_URL"))
	if err != nil {
		log.Fatal(err)
	}
	defer db.Close()
	ttl, err := time.ParseDuration(os.Getenv("SESSION_TTL"))
	if err != nil || ttl <= 0 {
		log.Fatal("set a positive SESSION_TTL")
	}
	sms, err := mobile.New(db, os.Getenv("SMS_MASTER_KEY"), os.Getenv("SMS_ADMIN_USERNAME"), os.Getenv("SMS_LOCAL") == "true")
	if err != nil {
		log.Fatal(err)
	}
	content := sitecontent.Service{DB: db}
	if err = content.Initialize(context.Background()); err != nil {
		log.Fatal(err)
	}
	srv := http.Server{Addr: os.Getenv("LISTEN_ADDR"), Handler: httpapi.SiteRoutes(httpapi.MobileRoutes(httpapi.New(identity.New(postgres.Identity{DB: db}, ttl), os.Getenv("COOKIE_SECURE") != "false"), sms), content), ReadHeaderTimeout: 5 * time.Second}
	log.Fatal(srv.ListenAndServe())
}
