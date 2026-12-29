package notifications

import (
	"crypto/ecdh"
	"crypto/rand"
	"encoding/base64"
	"testing"

	"github.com/SherClockHolmes/webpush-go"
)

func TestPushDefaultsOnForTimeSensitiveKinds(t *testing.T) {
	for _, kind := range []string{"attendance.finalized", "session.cancelled", "grade.released", "exam.result"} {
		if !contains(Default(kind).Channels, "push") {
			t.Errorf("%s should default to push channel, got %v", kind, Default(kind).Channels)
		}
	}
	for _, kind := range []string{"tuition.issued", "task.assigned", "activity.published"} {
		if contains(Default(kind).Channels, "push") {
			t.Errorf("%s should not default to push channel", kind)
		}
	}
	cfg := Default("attendance.finalized")
	cfg.Channels = []string{"inapp", "push", "sms"}
	if err := cfg.Validate("attendance"); err != nil {
		t.Errorf("three channels should validate: %v", err)
	}
	cfg.Channels = []string{"push", "push"}
	if err := cfg.Validate("attendance"); err == nil {
		t.Error("duplicate channel should not validate")
	}
}

func TestPushClientKeyValidation(t *testing.T) {
	priv, pub, err := webpush.GenerateVAPIDKeys()
	if err != nil {
		t.Fatal(err)
	}
	if _, err := NewPushClient(pub, priv, "mailto:admin@example.com"); err != nil {
		t.Errorf("generated keys rejected: %v", err)
	}
	if _, err := NewPushClient("bad", priv, ""); err == nil {
		t.Error("bad public key accepted")
	}
	if _, err := NewPushClient(pub, "bad", ""); err == nil {
		t.Error("bad private key accepted")
	}
	if _, err := NewPushClient(pub, priv, "ftp://x"); err == nil {
		t.Error("bad subject accepted")
	}
	t.Setenv("VAPID_PUBLIC_KEY", "")
	t.Setenv("VAPID_PRIVATE_KEY", "")
	if c, err := PushFromEnv(); c != nil || err != nil {
		t.Errorf("unset env should mean unconfigured, got %v %v", c, err)
	}
	t.Setenv("VAPID_PUBLIC_KEY", pub)
	if _, err := PushFromEnv(); err == nil {
		t.Error("half-configured env accepted")
	}
}

func TestPushSubscriptionValidation(t *testing.T) {
	key, err := ecdh.P256().GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	auth := make([]byte, 16)
	rand.Read(auth)
	var sub PushSubscription
	sub.Endpoint = "https://push.example.com/sub/1"
	sub.Keys.P256dh = base64.RawURLEncoding.EncodeToString(key.PublicKey().Bytes())
	sub.Keys.Auth = base64.RawURLEncoding.EncodeToString(auth)
	if err := sub.Validate(); err != nil {
		t.Errorf("valid subscription rejected: %v", err)
	}
	sub.Endpoint = "http://push.example.com/sub/1"
	if err := sub.Validate(); err == nil {
		t.Error("http endpoint accepted")
	}
	sub.Endpoint = "https://push.example.com/sub/1"
	sub.Keys.Auth = "AA"
	if err := sub.Validate(); err == nil {
		t.Error("short auth accepted")
	}
}
