package notifications

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"

	"github.com/SherClockHolmes/webpush-go"
)

// PushClient sends Web Push notifications with VAPID keys from the environment.
//
//	VAPID_PUBLIC_KEY   base64url uncompressed P-256 point (65 bytes)
//	VAPID_PRIVATE_KEY  base64url private scalar (32 bytes)
//	VAPID_SUBJECT      mailto: or https: contact (default mailto:admin@localhost)
//
// Generate a pair once, e.g. with: npx web-push generate-vapid-keys
// When the keys are unset push is simply not configured: subscriptions are
// still stored and deliveries end as "blocked" until keys are provided.
type PushClient struct {
	PublicKey  string
	privateKey string
	subject    string
	httpClient webpush.HTTPClient
}

func PushFromEnv() (*PushClient, error) {
	pub := strings.TrimSpace(os.Getenv("VAPID_PUBLIC_KEY"))
	priv := strings.TrimSpace(os.Getenv("VAPID_PRIVATE_KEY"))
	if pub == "" && priv == "" {
		return nil, nil
	}
	if pub == "" || priv == "" {
		return nil, errors.New("VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY must be set together")
	}
	return NewPushClient(pub, priv, os.Getenv("VAPID_SUBJECT"))
}

func NewPushClient(pub, priv, subject string) (*PushClient, error) {
	p, err := base64.RawURLEncoding.DecodeString(pub)
	if err != nil || len(p) != 65 || p[0] != 0x04 {
		return nil, errors.New("VAPID_PUBLIC_KEY must be a base64url uncompressed P-256 public key")
	}
	d, err := base64.RawURLEncoding.DecodeString(priv)
	if err != nil || len(d) != 32 {
		return nil, errors.New("VAPID_PRIVATE_KEY must be a base64url 32-byte private key")
	}
	if subject == "" {
		subject = "mailto:admin@localhost"
	}
	if !strings.HasPrefix(subject, "mailto:") && !strings.HasPrefix(subject, "https://") {
		return nil, errors.New("VAPID_SUBJECT must start with mailto: or https://")
	}
	return &PushClient{PublicKey: pub, privateKey: priv, subject: subject,
		httpClient: &http.Client{Timeout: 15 * time.Second}}, nil
}

// PushSubscription is the browser PushSubscription JSON shape.
type PushSubscription struct {
	Endpoint string `json:"endpoint"`
	Keys     struct {
		P256dh string `json:"p256dh"`
		Auth   string `json:"auth"`
	} `json:"keys"`
}

func (p PushSubscription) Validate() error {
	u, err := url.Parse(p.Endpoint)
	if err != nil || u.Scheme != "https" || u.Host == "" || len(p.Endpoint) > 2048 {
		return Invalid
	}
	key, err := base64.RawURLEncoding.DecodeString(p.Keys.P256dh)
	if err != nil || len(key) != 65 || key[0] != 0x04 {
		return Invalid
	}
	auth, err := base64.RawURLEncoding.DecodeString(p.Keys.Auth)
	if err != nil || len(auth) < 16 || len(auth) > 64 {
		return Invalid
	}
	return nil
}

type PushStatus struct {
	Configured bool   `json:"configured"`
	PublicKey  string `json:"publicKey"`
	Subscribed bool   `json:"subscribed"`
	Devices    int    `json:"devices"`
}

func (s Store) actor(ctx context.Context, h []byte, center string) (int64, error) {
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return 0, err
	}
	defer tx.Rollback()
	return currentActor(ctx, tx, h, center)
}

func (s Store) PushStatus(ctx context.Context, h []byte, center, endpoint string) (PushStatus, error) {
	account, err := s.actor(ctx, h, center)
	if err != nil {
		return PushStatus{}, err
	}
	out := PushStatus{}
	if s.Push != nil {
		out.Configured = true
		out.PublicKey = s.Push.PublicKey
	}
	err = s.DB.QueryRowContext(ctx,
		`SELECT count(*), COALESCE(bool_or(endpoint=$3),false) FROM push_subscriptions WHERE account_id=$1 AND center=$2`,
		account, center, endpoint).Scan(&out.Devices, &out.Subscribed)
	return out, err
}

func (s Store) SubscribePush(ctx context.Context, h []byte, center string, sub PushSubscription, userAgent string) error {
	if err := sub.Validate(); err != nil {
		return err
	}
	account, err := s.actor(ctx, h, center)
	if err != nil {
		return err
	}
	if len(userAgent) > 300 {
		userAgent = userAgent[:300]
	}
	// An endpoint belongs to one browser profile; re-subscribing (possibly as
	// another account on a shared device) moves it to the current account.
	_, err = s.DB.ExecContext(ctx, `INSERT INTO push_subscriptions(account_id,center,endpoint,p256dh,auth,user_agent)
	 VALUES($1,$2,$3,$4,$5,$6)
	 ON CONFLICT(endpoint) DO UPDATE SET account_id=EXCLUDED.account_id,center=EXCLUDED.center,
	   p256dh=EXCLUDED.p256dh,auth=EXCLUDED.auth,user_agent=EXCLUDED.user_agent,
	   failure_count=0,updated_at=now()`,
		account, center, sub.Endpoint, sub.Keys.P256dh, sub.Keys.Auth, userAgent)
	return err
}

func (s Store) UnsubscribePush(ctx context.Context, h []byte, center, endpoint string) error {
	account, err := s.actor(ctx, h, center)
	if err != nil {
		return err
	}
	_, err = s.DB.ExecContext(ctx,
		`DELETE FROM push_subscriptions WHERE account_id=$1 AND center=$2 AND endpoint=$3`,
		account, center, endpoint)
	return err
}

type pushPayload struct {
	Title string `json:"title"`
	Body  string `json:"body"`
	URL   string `json:"url"`
	Tag   string `json:"tag"`
}

// sendPush delivers to every subscription of the account in the center.
// Returns state accepted|blocked|failed and a Persian detail. Dead
// subscriptions (404/410) are deleted; repeated failures are pruned too.
func (s Store) sendPush(ctx context.Context, center string, account int64, payload pushPayload) (string, string) {
	if s.Push == nil {
		return "blocked", "کلیدهای VAPID روی سرور تنظیم نشده‌اند؛ اعلان مرورگر فعال نیست."
	}
	rows, err := s.DB.QueryContext(ctx,
		`SELECT id,endpoint,p256dh,auth FROM push_subscriptions WHERE account_id=$1 AND center=$2`, account, center)
	if err != nil {
		return "failed", "خواندن اشتراک‌های اعلان مرورگر ممکن نشد."
	}
	type sub struct{ id, endpoint, p256dh, auth string }
	subs := []sub{}
	for rows.Next() {
		var v sub
		if err = rows.Scan(&v.id, &v.endpoint, &v.p256dh, &v.auth); err != nil {
			rows.Close()
			return "failed", "خواندن اشتراک‌های اعلان مرورگر ممکن نشد."
		}
		subs = append(subs, v)
	}
	rows.Close()
	if err = rows.Err(); err != nil {
		return "failed", "خواندن اشتراک‌های اعلان مرورگر ممکن نشد."
	}
	if len(subs) == 0 {
		return "blocked", "مخاطب اعلان مرورگر را روی هیچ دستگاهی فعال نکرده است."
	}
	message, _ := json.Marshal(payload)
	sent, dead := 0, 0
	for _, v := range subs {
		resp, err := webpush.SendNotificationWithContext(ctx, message, &webpush.Subscription{
			Endpoint: v.endpoint,
			Keys:     webpush.Keys{Auth: v.auth, P256dh: v.p256dh},
		}, &webpush.Options{
			HTTPClient:      s.Push.httpClient,
			Subscriber:      s.Push.subject,
			TTL:             24 * 60 * 60,
			Urgency:         webpush.UrgencyNormal,
			VAPIDPublicKey:  s.Push.PublicKey,
			VAPIDPrivateKey: s.Push.privateKey,
		})
		if err != nil {
			s.notePushFailure(ctx, v.id)
			continue
		}
		io.Copy(io.Discard, io.LimitReader(resp.Body, 4096))
		resp.Body.Close()
		switch {
		case resp.StatusCode >= 200 && resp.StatusCode < 300:
			sent++
			_, _ = s.DB.ExecContext(ctx,
				`UPDATE push_subscriptions SET failure_count=0,last_success_at=now(),updated_at=now() WHERE id=$1`, v.id)
		case resp.StatusCode == http.StatusNotFound || resp.StatusCode == http.StatusGone:
			dead++
			_, _ = s.DB.ExecContext(ctx, `DELETE FROM push_subscriptions WHERE id=$1`, v.id)
		default:
			s.notePushFailure(ctx, v.id)
		}
	}
	if sent > 0 {
		return "accepted", fmt.Sprintf("اعلان مرورگر به %d دستگاه ارسال شد.", sent)
	}
	if dead == len(subs) {
		return "blocked", "اشتراک اعلان مرورگر مخاطب منقضی شده و حذف شد؛ باید دوباره فعال شود."
	}
	return "failed", "سرویس اعلان مرورگر درخواست را نپذیرفت."
}

func (s Store) notePushFailure(ctx context.Context, id string) {
	_, _ = s.DB.ExecContext(ctx,
		`UPDATE push_subscriptions SET failure_count=failure_count+1,updated_at=now() WHERE id=$1`, id)
	_, _ = s.DB.ExecContext(ctx,
		`DELETE FROM push_subscriptions WHERE id=$1 AND failure_count>=10`, id)
}
