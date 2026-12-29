// arezo-backup: command-line backup tool for server cron and disaster recovery.
//
// Usage:
//
//	arezo-backup create           create a backup now
//	arezo-backup list             list backups
//	arezo-backup restore <name>   restore a backup (asks for confirmation)
package main

import (
	"arezo/internal/backup"
	"bufio"
	"context"
	"database/sql"
	"fmt"
	"os"
	"strings"

	_ "github.com/lib/pq"
)

func main() {
	if len(os.Args) < 2 {
		fmt.Fprintln(os.Stderr, "usage: arezo-backup create|list|restore <name>")
		os.Exit(2)
	}
	db, err := sql.Open("postgres", os.Getenv("DATABASE_URL"))
	if err != nil {
		fatal(err)
	}
	defer db.Close()
	svc := backup.FromEnv(db)
	ctx := context.Background()
	switch os.Args[1] {
	case "create":
		meta, err := svc.Create(ctx, "manual", "cli")
		if err != nil {
			fatal(err)
		}
		fmt.Printf("%s  %d bytes  sha256=%s  files=%d\n", meta.Name, meta.Size, meta.SHA256, meta.Files)
	case "list":
		list, err := svc.List()
		if err != nil {
			fatal(err)
		}
		for _, m := range list {
			fmt.Printf("%s  %s  %s  %d bytes  sha256=%s\n", m.Name, m.CreatedAt.Format("2006-01-02 15:04"), m.Kind, m.Size, m.SHA256)
		}
	case "restore":
		if len(os.Args) < 3 {
			fatal(fmt.Errorf("restore needs a backup name"))
		}
		fmt.Printf("Restore %s? Current data will be replaced (a safety backup is taken first). Type RESTORE: ", os.Args[2])
		line, _ := bufio.NewReader(os.Stdin).ReadString('\n')
		if strings.TrimSpace(line) != "RESTORE" {
			fmt.Println("aborted")
			return
		}
		safety, err := svc.Restore(ctx, os.Args[2], "cli")
		if err != nil {
			fatal(err)
		}
		fmt.Println("restored; safety backup:", safety.Name)
	default:
		fatal(fmt.Errorf("unknown command %s", os.Args[1]))
	}
}

func fatal(err error) {
	fmt.Fprintln(os.Stderr, "arezo-backup:", err)
	os.Exit(1)
}
