package mobile

import (
	"context"
	"database/sql"
	"encoding/base64"
	"io"
	"net/http"
	"os"
	"strings"
	"testing"
)

type captureGateway struct {
	sender string
}

func (g *captureGateway) RoundTrip(req *http.Request) (*http.Response, error) {
	if err := req.ParseForm(); err != nil {
		return nil, err
	}
	g.sender = req.PostForm.Get("sender")
	return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(`{"return":{"status":200},"entries":[{"messageid":321}]}`))}, nil
}

func TestSharedNotificationLine(t *testing.T) {
	url := os.Getenv("AREZO_TEST_DATABASE_URL")
	if url == "" || os.Getenv("AREZO_ISOLATED_TESTS") != "true" {
		t.Skip("requires isolated database")
	}
	db, err := sql.Open("postgres", url)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	db.SetMaxOpenConns(1)
	ctx := context.Background()
	service, err := New(db, base64.StdEncoding.EncodeToString(make([]byte, 32)), "manager", false)
	if err != nil {
		t.Fatal(err)
	}
	// Shadow the gateway and session tables on this test's single connection.
	_, err = db.Exec(`CREATE TEMP TABLE sms_settings (LIKE public.sms_settings INCLUDING ALL);
 INSERT INTO sms_settings(singleton) VALUES(true);
 CREATE TEMP TABLE sessions (LIKE public.sessions INCLUDING DEFAULTS)`)
	if err != nil {
		t.Fatal(err)
	}
	_, err = db.Exec(`INSERT INTO sessions(token_hash,account_id,center,expires_at)
 SELECT $1,id,'school',now()+interval '10 minutes' FROM accounts WHERE username='manager'`, sessionHash("gateway-test"))
	if err != nil {
		t.Fatal(err)
	}
	gateway := &captureGateway{}
	original := client
	client = &http.Client{Transport: gateway}
	defer func() { client = original }()
	change := SettingsChange{Provider: "kavenegar", Key: "test-key", Template: "test-code", Revision: 1}
	if err = service.SaveSettings(ctx, "gateway-test", change); err != nil {
		t.Fatal(err)
	}
	if state, _, _ := service.SendNotification(ctx, "09000000000", "test", "grade.released", nil); state != "blocked" {
		t.Fatal(state)
	}
	change.Key = ""
	for index, line := range []string{"1000", "2000"} {
		change.Revision = int64(index + 2)
		change.Sender = &line
		if err = service.SaveSettings(ctx, "gateway-test", change); err != nil {
			t.Fatal(err)
		}
		state, id, _ := service.SendNotification(ctx, "09000000000", "test", "grade.released", nil)
		if state != "accepted" || id != "321" || gateway.sender != line {
			t.Fatal(state, id, gateway.sender)
		}
		var otp int64
		if err = db.QueryRow("SELECT otp_revision FROM sms_settings").Scan(&otp); err != nil || otp != 2 {
			t.Fatal(err, otp)
		}
	}
}
