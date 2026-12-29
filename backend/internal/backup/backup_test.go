package backup

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func fakeTools(t *testing.T) (dump, restore string) {
	t.Helper()
	dir := t.TempDir()
	dump = filepath.Join(dir, "pg_dump")
	// pg_dump -Fc ... -f <path> <url>: write a fake dump to the -f path.
	script := "#!/bin/sh\nout=\"\"\nprev=\"\"\nfor a in \"$@\"; do if [ \"$prev\" = \"-f\" ]; then out=\"$a\"; fi; prev=\"$a\"; done\nprintf 'FAKE-DUMP' > \"$out\"\n"
	if err := os.WriteFile(dump, []byte(script), 0o755); err != nil {
		t.Fatal(err)
	}
	restore = filepath.Join(dir, "pg_restore")
	if err := os.WriteFile(restore, []byte("#!/bin/sh\necho restored \"$@\" >> "+filepath.Join(dir, "restore.log")+"\n"), 0o755); err != nil {
		t.Fatal(err)
	}
	return dump, restore
}

func TestCreateListRestoreDelete(t *testing.T) {
	dump, restore := fakeTools(t)
	svc := &Service{Dir: t.TempDir(), DatabaseURL: "postgres://x", DumpBin: dump, RestoreBin: restore}
	ctx := context.Background()
	meta, err := svc.Create(ctx, "manual", "manager")
	if err != nil {
		t.Fatal(err)
	}
	if meta.SHA256 == "" || meta.Size == 0 || meta.Database == 0 {
		t.Fatalf("bad meta %+v", meta)
	}
	list, err := svc.List()
	if err != nil || len(list) != 1 || list[0].Name != meta.Name {
		t.Fatalf("list %v %v", list, err)
	}
	// Restore takes a safety backup first, then runs pg_restore.
	safety, err := svc.Restore(ctx, meta.Name, "manager")
	if err != nil {
		t.Fatal(err)
	}
	if safety.Kind != "pre-restore" {
		t.Fatalf("safety kind %s", safety.Kind)
	}
	list, _ = svc.List()
	if len(list) != 2 {
		t.Fatalf("expected safety backup too, got %d", len(list))
	}
	// Tampered archive is rejected by checksum.
	p := filepath.Join(svc.Dir, meta.Name)
	data, _ := os.ReadFile(p)
	data[len(data)-5] ^= 0xff
	os.WriteFile(p, data, 0o640)
	if _, err := svc.Restore(ctx, meta.Name, "manager"); err == nil {
		t.Fatal("tampered backup restored")
	}
	if err := svc.Delete(meta.Name); err != nil {
		t.Fatal(err)
	}
	if _, _, err := svc.Open(meta.Name); err == nil {
		t.Fatal("deleted backup still openable")
	}
	if _, err := svc.Restore(ctx, "../etc/passwd", "manager"); err == nil {
		t.Fatal("path traversal accepted")
	}
}

func TestUploadRejectsGarbage(t *testing.T) {
	dump, restore := fakeTools(t)
	svc := &Service{Dir: t.TempDir(), DatabaseURL: "postgres://x", DumpBin: dump, RestoreBin: restore}
	if _, err := svc.Upload(context.Background(), strings.NewReader("not a backup"), "manager"); err == nil {
		t.Fatal("garbage upload accepted")
	}
	meta, err := svc.Create(context.Background(), "manual", "manager")
	if err != nil {
		t.Fatal(err)
	}
	f, _, err := svc.Open(meta.Name)
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	up, err := svc.Upload(context.Background(), f, "manager")
	if err != nil {
		t.Fatal(err)
	}
	if up.Kind != "uploaded" {
		t.Fatalf("kind %s", up.Kind)
	}
}

func TestFailureMessagesAndStatus(t *testing.T) {
	err := wrapErr(os.ErrPermission)
	var f *Failure
	if !errors.As(err, &f) || !strings.Contains(f.Msg, "قابل نوشتن نیست") {
		t.Fatalf("permission message: %v", err)
	}
	dump, restore := fakeTools(t)
	svc := &Service{Dir: t.TempDir(), DumpBin: dump, RestoreBin: restore}
	if st := svc.Status(); !st.Ready || !st.Writable {
		t.Fatalf("status %+v", st)
	}
	svc.DumpBin = "pg_dump-does-not-exist-xyz"
	if st := svc.Status(); st.Ready || st.Message == "" {
		t.Fatalf("missing tool status %+v", st)
	}
}

func TestPgEnvParsesURI(t *testing.T) {
	env, ok := pgEnv("postgres://arezo:s3cret@db:5432/arezo?sslmode=disable")
	if !ok {
		t.Fatal("URI not parsed")
	}
	joined := strings.Join(env, "\n")
	for _, want := range []string{"PGHOST=db", "PGPORT=5432", "PGUSER=arezo", "PGPASSWORD=s3cret", "PGDATABASE=arezo", "PGSSLMODE=disable"} {
		if !strings.Contains(joined, want) {
			t.Fatalf("missing %s in %v", want, env)
		}
	}
	if strings.Contains(joined, "PGDATABASE=postgres://") {
		t.Fatal("URI leaked into PGDATABASE (libpq does not expand it there)")
	}
	env, ok = pgEnv("host=db user=arezo password='a b' dbname=arezo sslmode=disable")
	if !ok || !strings.Contains(strings.Join(env, "\n"), "PGPASSWORD=a b") {
		t.Fatalf("keyword DSN: %v %v", ok, env)
	}
}

func TestToolFailureScrubsPassword(t *testing.T) {
	svc := &Service{DatabaseURL: "postgres://arezo:s3cret@db/arezo?sslmode=disable"}
	err := svc.toolFailure("pg_dump", []byte("pg_dump: error: connection to server at \"db\" failed: password s3cret rejected"), errors.New("exit status 1"))
	var f *Failure
	if !errors.As(err, &f) {
		t.Fatal("not a Failure")
	}
	if strings.Contains(f.Msg, "s3cret") || !strings.Contains(f.Msg, "علت دقیق") {
		t.Fatalf("message not scrubbed/detailed: %s", f.Msg)
	}
}
