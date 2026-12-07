package sitecontent

import (
	"arezo/migrations"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"errors"
	_ "github.com/lib/pq"
	"os"
	"testing"
	"time"
)

func TestDraftAndPublication(t *testing.T) {
	url := os.Getenv("AREZO_TEST_DATABASE_URL")
	if url == "" {
		t.Skip("requires isolated database")
	}
	ctx := context.Background()
	db, e := sql.Open("postgres", url)
	if e != nil {
		t.Fatal(e)
	}
	defer db.Close()
	if e = migrations.Apply(ctx, db, true); e != nil {
		t.Fatal(e)
	}
	s := Service{DB: db}
	if e = s.Initialize(ctx); e != nil {
		t.Fatal(e)
	}
	token := "site-content-test"
	sum := sha256.Sum256([]byte(token))
	hash := sum[:]
	if _, e = db.Exec("INSERT INTO sessions(token_hash,account_id,center,expires_at) SELECT $1,id,'school',$2 FROM accounts WHERE username='manager' ON CONFLICT(token_hash) DO UPDATE SET expires_at=EXCLUDED.expires_at", hash, time.Now().Add(time.Hour)); e != nil {
		t.Fatal(e)
	}

	image, _ := base64.StdEncoding.DecodeString("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jX1kAAAAASUVORK5CYII=")
	if _, e = s.Upload(ctx, "", image); !errors.Is(e, Denied) {
		t.Fatal(e)
	}
	path, e := s.Upload(ctx, token, image)
	if e != nil {
		t.Fatal(e)
	}
	if _, _, e = s.Media(ctx, path[len("/api/site/media/"):]); e != nil {
		t.Fatal(e)
	}
	original, e := s.Read(ctx, token, true)
	if e != nil {
		t.Fatal(e)
	}
	defer func() {
		current, e := s.Read(ctx, token, true)
		if e == nil {
			original.Revision = current.Revision
			s.Save(ctx, token, original, true)
		}
	}()
	var candidate Document
	b, _ := json.Marshal(original)
	json.Unmarshal(b, &candidate)
	candidate.Content.Works[0].Title = "اثر پذیرش"
	if e = s.Save(ctx, "unauthorized", candidate, false); !errors.Is(e, Denied) {
		t.Fatal(e)
	}
	if e = s.Save(ctx, token, candidate, false); e != nil {
		t.Fatal(e)
	}
	public, e := s.Read(ctx, "", false)
	if e != nil || public.Content.Works[0].Title != original.Content.Works[0].Title {
		t.Fatal("draft leaked", e)
	}
	if e = s.Save(ctx, token, candidate, true); !errors.Is(e, Conflict) {
		t.Fatal("stale revision accepted", e)
	}
	candidate.Revision++
	if e = s.Save(ctx, token, candidate, true); e != nil {
		t.Fatal(e)
	}
	public, e = s.Read(ctx, "", false)
	if e != nil || public.Content.Works[0].Title != "اثر پذیرش" {
		t.Fatal(e)
	}
	candidate.Revision++
	candidate.Content.Navigation[0][0] = "javascript:alert(1)"
	if e = s.Save(ctx, token, candidate, true); !errors.Is(e, Invalid) {
		t.Fatal("invalid link accepted", e)
	}
}
