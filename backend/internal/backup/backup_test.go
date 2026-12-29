package backup

import (
	"bytes"
	"context"
	"errors"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func testMasterKey() []byte { return bytes.Repeat([]byte{0x42}, 32) }

func testService(t *testing.T) *Service {
	t.Helper()
	dump, restore := fakeTools(t)
	return &Service{Dir: t.TempDir(), DatabaseURL: "postgres://x", DumpBin: dump, RestoreBin: restore, masterKey: testMasterKey()}
}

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
	svc := testService(t)
	ctx := context.Background()
	meta, err := svc.Create(ctx, "manual", "manager")
	if err != nil {
		t.Fatal(err)
	}
	if meta.SHA256 == "" || meta.Size == 0 || meta.Database == 0 || !meta.Encrypted {
		t.Fatalf("bad meta %+v", meta)
	}
	// On disk it is an encrypted archive, not a readable tar.gz.
	raw, err := os.ReadFile(filepath.Join(svc.Dir, meta.Name))
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.HasPrefix(raw, []byte(encMagic)) || bytes.Contains(raw, []byte("FAKE-DUMP")) {
		t.Fatal("backup on disk is not encrypted")
	}
	list, err := svc.List()
	if err != nil || len(list) != 1 || list[0].Name != meta.Name {
		t.Fatalf("list %v %v", list, err)
	}
	// Restore takes a safety backup first, then runs pg_restore.
	outcome, err := svc.Restore(ctx, meta.Name, "manager")
	if err != nil {
		t.Fatal(err)
	}
	if outcome.Safety.Kind != "pre-restore" || !outcome.Encrypted || outcome.Warning != "" {
		t.Fatalf("outcome %+v", outcome)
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
	svc := testService(t)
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
	if up.Kind != "uploaded" || !up.Encrypted || up.Warning != "" {
		t.Fatalf("uploaded meta %+v", up)
	}
}

func TestFailureMessagesAndStatus(t *testing.T) {
	err := wrapErr(os.ErrPermission)
	var f *Failure
	if !errors.As(err, &f) || !strings.Contains(f.Msg, "قابل نوشتن نیست") {
		t.Fatalf("permission message: %v", err)
	}
	dump, restore := fakeTools(t)
	svc := &Service{Dir: t.TempDir(), DumpBin: dump, RestoreBin: restore, masterKey: testMasterKey()}
	if st := svc.Status(); !st.Ready || !st.Writable || !st.Encryption {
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

// Tampering with an encrypted backup is detected on restore even if the
// attacker also fixes the sidecar metadata checksum, and nothing is
// restored (no safety backup is taken, pg_restore never runs).
func TestEncryptedBackupTamperAndWrongKey(t *testing.T) {
	svc := testService(t)
	ctx := context.Background()
	meta, err := svc.Create(ctx, "manual", "manager")
	if err != nil {
		t.Fatal(err)
	}

	// Wrong master key: authentication fails, restore is refused.
	other := &Service{Dir: svc.Dir, DatabaseURL: svc.DatabaseURL, DumpBin: svc.DumpBin,
		RestoreBin: svc.RestoreBin, masterKey: bytes.Repeat([]byte{0x99}, 32)}
	if _, err := other.Restore(ctx, meta.Name, "manager"); !errors.Is(err, Integrity) {
		t.Fatalf("wrong-key restore: %v", err)
	}
	// Uploading it under the wrong key is refused too.
	raw, _ := os.ReadFile(filepath.Join(svc.Dir, meta.Name))
	if _, err := other.Upload(ctx, bytes.NewReader(raw), "manager"); !errors.Is(err, Integrity) {
		t.Fatalf("wrong-key upload: %v", err)
	}

	// Flip one ciphertext byte and fix up the metadata SHA-256 to match:
	// AES-GCM must still catch it.
	p := filepath.Join(svc.Dir, meta.Name)
	data, _ := os.ReadFile(p)
	data[len(data)/2] ^= 0xff
	if err := os.WriteFile(p, data, 0o600); err != nil {
		t.Fatal(err)
	}
	sum, size, err := hashFile(p)
	if err != nil {
		t.Fatal(err)
	}
	meta.SHA256, meta.Size = sum, size
	if err := svc.writeMeta(meta); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.Restore(ctx, meta.Name, "manager"); !errors.Is(err, Integrity) {
		t.Fatalf("tampered restore: %v", err)
	}
	if list, _ := svc.List(); len(list) != 1 {
		t.Fatalf("tampered restore must not take a safety backup, list=%d", len(list))
	}

	// Truncation (dropping the final record) is detected as well.
	meta2, err := svc.Create(ctx, "manual", "manager")
	if err != nil {
		t.Fatal(err)
	}
	p2 := filepath.Join(svc.Dir, meta2.Name)
	data2, _ := os.ReadFile(p2)
	if err := os.WriteFile(p2, data2[:len(data2)-10], 0o600); err != nil {
		t.Fatal(err)
	}
	sum, size, _ = hashFile(p2)
	meta2.SHA256, meta2.Size = sum, size
	if err := svc.writeMeta(meta2); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.Restore(ctx, meta2.Name, "manager"); !errors.Is(err, Integrity) {
		t.Fatalf("truncated restore: %v", err)
	}
}

// Old unencrypted backups still upload and restore, with a warning, and the
// pre-restore safety backup is encrypted.
func TestLegacyUnencryptedBackupRestoreWithWarning(t *testing.T) {
	svc := testService(t)
	ctx := context.Background()
	src := t.TempDir()
	if err := os.WriteFile(filepath.Join(src, "database.dump"), []byte("FAKE-DUMP"), 0o600); err != nil {
		t.Fatal(err)
	}
	var plain bytes.Buffer
	if err := writeArchive(&plain, src, []byte(`{"app":"ArezoHighSchool"}`)); err != nil {
		t.Fatal(err)
	}
	up, err := svc.Upload(ctx, &plain, "manager")
	if err != nil {
		t.Fatal(err)
	}
	if up.Encrypted || !strings.Contains(up.Warning, "بدون رمزنگاری") {
		t.Fatalf("legacy upload meta %+v", up)
	}
	outcome, err := svc.Restore(ctx, up.Name, "manager")
	if err != nil {
		t.Fatal(err)
	}
	if outcome.Encrypted || !strings.Contains(outcome.Warning, "بدون رمزنگاری") {
		t.Fatalf("legacy outcome %+v", outcome)
	}
	if !outcome.Safety.Encrypted {
		t.Fatal("safety backup must be encrypted")
	}
	list, _ := svc.List()
	for _, m := range list {
		if m.Name == up.Name && (m.Encrypted || m.Warning == "") {
			t.Fatalf("legacy list meta %+v", m)
		}
	}
}

// Without a master key no backup is created (never silently unencrypted)
// and Status explains why in Persian.
func TestCreateFailsWithoutMasterKey(t *testing.T) {
	dump, restore := fakeTools(t)
	svc := &Service{Dir: t.TempDir(), DatabaseURL: "postgres://x", DumpBin: dump, RestoreBin: restore}
	_, err := svc.Create(context.Background(), "manual", "manager")
	var f *Failure
	if !errors.As(err, &f) || !strings.Contains(f.Msg, "SMS_MASTER_KEY") {
		t.Fatalf("create without key: %v", err)
	}
	if st := svc.Status(); st.Ready || st.Encryption || !strings.Contains(st.Message, "SMS_MASTER_KEY") {
		t.Fatalf("status without key %+v", st)
	}
	if list, _ := svc.List(); len(list) != 0 {
		t.Fatalf("unencrypted backup was created: %v", list)
	}
}

// Chunked stream: round-trip across chunks, tamper/truncation/trailing
// garbage all fail authentication.
func TestChunkedEncryptionStream(t *testing.T) {
	svc := &Service{masterKey: testMasterKey()}
	gcm, err := svc.backupAEAD()
	if err != nil {
		t.Fatal(err)
	}
	plain := bytes.Repeat([]byte("arezo-backup!"), 40) // 520 bytes, many 64-byte chunks
	var buf bytes.Buffer
	enc, err := newEncryptWriter(&buf, gcm, 64)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := enc.Write(plain[:100]); err != nil {
		t.Fatal(err)
	}
	if _, err := enc.Write(plain[100:]); err != nil {
		t.Fatal(err)
	}
	if err := enc.Close(); err != nil {
		t.Fatal(err)
	}
	sealed := buf.Bytes()
	read := func(data []byte) ([]byte, error) {
		dec, err := newDecryptReader(bytes.NewReader(data), gcm)
		if err != nil {
			return nil, err
		}
		return io.ReadAll(dec)
	}
	got, err := read(sealed)
	if err != nil || !bytes.Equal(got, plain) {
		t.Fatalf("round trip: %v %q", err, got)
	}
	tampered := append([]byte(nil), sealed...)
	tampered[encHeaderSize+10] ^= 0xff
	if _, err := read(tampered); !errors.Is(err, Integrity) {
		t.Fatalf("tampered chunk: %v", err)
	}
	if _, err := read(sealed[:len(sealed)-5]); !errors.Is(err, Integrity) {
		t.Fatalf("truncated stream: %v", err)
	}
	if _, err := read(append(append([]byte(nil), sealed...), 0x00)); !errors.Is(err, Integrity) {
		t.Fatalf("trailing garbage: %v", err)
	}
}
