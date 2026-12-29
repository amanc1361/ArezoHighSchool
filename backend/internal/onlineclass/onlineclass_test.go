package onlineclass

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"strings"
	"testing"
)

func TestToken(t *testing.T) {
	tok, err := token("key123", "secret456", "school-7", "رؤیا", "room1", true)
	if err != nil {
		t.Fatal(err)
	}
	parts := strings.Split(tok, ".")
	if len(parts) != 3 {
		t.Fatalf("parts %d", len(parts))
	}
	mac := hmac.New(sha256.New, []byte("secret456"))
	mac.Write([]byte(parts[0] + "." + parts[1]))
	if base64.RawURLEncoding.EncodeToString(mac.Sum(nil)) != parts[2] {
		t.Fatal("bad signature")
	}
	body, _ := base64.RawURLEncoding.DecodeString(parts[1])
	var claims struct {
		Iss   string `json:"iss"`
		Video struct {
			Room       string `json:"room"`
			CanPublish bool   `json:"canPublish"`
			RoomAdmin  bool   `json:"roomAdmin"`
		} `json:"video"`
	}
	if json.Unmarshal(body, &claims) != nil || claims.Iss != "key123" || claims.Video.Room != "room1" || !claims.Video.CanPublish || !claims.Video.RoomAdmin {
		t.Fatalf("claims %s", body)
	}
	student, _ := token("k", "s", "id", "n", "r", false)
	sb, _ := base64.RawURLEncoding.DecodeString(strings.Split(student, ".")[1])
	if !strings.Contains(string(sb), `"canPublish":false`) {
		t.Fatalf("student can publish: %s", sb)
	}
}

func TestResolveSettings(t *testing.T) {
	// Stale panel secret for the server-managed host must not override env.
	url, key, secret := resolveSettings("wss://live.example.ir", "arezo", "stale-wrong",
		"wss://live.example.ir", "arezo", "real-secret")
	if url != "wss://live.example.ir" || key != "arezo" || secret != "real-secret" {
		t.Fatalf("same host: %q %q %q", url, key, secret)
	}
	// Blank panel values use env trio.
	url, key, secret = resolveSettings("", "", "stale", "wss://live.example.ir", "arezo", "real")
	if secret != "real" || key != "arezo" {
		t.Fatalf("blank: %q %q %q", url, key, secret)
	}
	// External LiveKit host: panel values win.
	url, key, secret = resolveSettings("wss://lk.other.ir", "extkey", "extsecret",
		"wss://live.example.ir", "arezo", "real")
	if url != "wss://lk.other.ir" || key != "extkey" || secret != "extsecret" {
		t.Fatalf("external: %q %q %q", url, key, secret)
	}
}

func TestSecretRoundTrip(t *testing.T) {
	t.Setenv("SMS_MASTER_KEY", base64.StdEncoding.EncodeToString(make([]byte, 32)))
	enc, err := encryptSecret("livekit-secret")
	if err != nil {
		t.Fatal(err)
	}
	plain, err := decryptSecret(enc)
	if err != nil || plain != "livekit-secret" {
		t.Fatalf("%q %v", plain, err)
	}
}
