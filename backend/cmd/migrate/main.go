package main

import (
	"arezo/migrations"
	"context"
	"database/sql"
	"flag"
	_ "github.com/lib/pq"
	"log"
	"os"
)

func main() {
	demo := flag.Bool("demo", false, "seed local demonstration accounts")
	flag.Parse()
	db, err := sql.Open("postgres", os.Getenv("DATABASE_URL"))
	if err != nil {
		log.Fatal(err)
	}
	defer db.Close()
	if err = migrations.Apply(context.Background(), db, *demo); err != nil {
		log.Fatal(err)
	}
}
