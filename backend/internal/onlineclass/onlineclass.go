package onlineclass

import (
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"os"
	"strings"
	"time"

	"arezo/internal/access"
)

var (
	Invalid  = errors.New("invalid")
	NotFound = errors.New("not found")
	Disabled = errors.New("online class is disabled")
)

type Store struct{ DB *sql.DB }

type Settings struct {
	Enabled          bool   `json:"enabled"`
	RecordingEnabled bool   `json:"recordingEnabled"`
	URL              string `json:"url"`
	APIKey           string `json:"apiKey"`
	HasSecret        bool   `json:"hasSecret"`
	Ready            bool   `json:"ready"`
}

type Session struct {
	ID         string    `json:"id"`
	Title      string    `json:"title"`
	ClassTitle string    `json:"classTitle"`
	StartsAt   time.Time `json:"startsAt"`
	EndsAt     time.Time `json:"endsAt"`
	Joinable   bool      `json:"joinable"`
	Teacher    bool      `json:"teacher"`
}

type User struct {
	AccountID int64
	Name      string
	Username  string
	Role      string
	CanManage bool
	CanRecord bool
}

func (s Store) user(ctx context.Context, hash []byte, center string) (User, error) {
	var u User
	err := s.DB.QueryRowContext(ctx, `SELECT a.id,a.display_name,a.username,m.role,
	 EXISTS(SELECT FROM effective_permissions ep WHERE ep.account_id=m.account_id AND ep.center=m.center AND ep.code='onlineclass.manage'),
	 EXISTS(SELECT FROM effective_permissions ep WHERE ep.account_id=m.account_id AND ep.center=m.center AND ep.code='onlineclass.record')
	 FROM sessions s JOIN memberships m USING(account_id,center) JOIN accounts a ON a.id=m.account_id
	 WHERE s.token_hash=$1 AND s.center=$2 AND s.expires_at>now() AND m.active AND m.deleted_at IS NULL
	 AND EXISTS(SELECT FROM effective_permissions ep WHERE ep.account_id=m.account_id AND ep.center=m.center AND ep.code='onlineclass.join')`,
		hash, center).Scan(&u.AccountID, &u.Name, &u.Username, &u.Role, &u.CanManage, &u.CanRecord)
	if errors.Is(err, sql.ErrNoRows) {
		return u, access.Denied
	}
	return u, err
}

type rawSettings struct {
	Settings
	secret string
}

func masterKey() ([]byte, error) {
	k, err := base64.StdEncoding.DecodeString(os.Getenv("SMS_MASTER_KEY"))
	if err != nil || len(k) != 32 {
		return nil, fmt.Errorf("master key unavailable")
	}
	return k, nil
}

func encryptSecret(plain string) ([]byte, error) {
	key, err := masterKey()
	if err != nil {
		return nil, err
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}
	nonce := make([]byte, gcm.NonceSize())
	if _, err = rand.Read(nonce); err != nil {
		return nil, err
	}
	return gcm.Seal(nonce, nonce, []byte(plain), nil), nil
}

func decryptSecret(data []byte) (string, error) {
	if len(data) == 0 {
		return "", nil
	}
	key, err := masterKey()
	if err != nil {
		return "", err
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return "", err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return "", err
	}
	if len(data) < gcm.NonceSize() {
		return "", fmt.Errorf("corrupt secret")
	}
	plain, err := gcm.Open(nil, data[:gcm.NonceSize()], data[gcm.NonceSize():], nil)
	return string(plain), err
}

func hostOf(raw string) string {
	raw = strings.TrimSpace(raw)
	for _, p := range []string{"wss://", "ws://", "https://", "http://"} {
		raw = strings.TrimPrefix(raw, p)
	}
	if i := strings.IndexAny(raw, "/:"); i >= 0 {
		raw = raw[:i]
	}
	return strings.ToLower(raw)
}

func isLocalHost(host string) bool {
	return host == "localhost" || host == "127.0.0.1" || host == "::1"
}

// resolveSettings merges panel settings with server environment. When the
// panel points at the LiveKit this server itself manages (the normal
// deployment), the server key/secret are authoritative: a stale secret
// typed into the panel earlier must not silently override the real one and
// break every token.
//
// The bundled deployment reaches here in several shapes, and all of them
// must work: deploy.sh sets LIVEKIT_URL=wss://live.<domain>, while a manual
// `docker compose up` from compose.yaml/.env.example used to default
// LIVEKIT_URL to ws://localhost:7880 (or leave it empty) with the public
// wss://live.<domain> address only in the panel. Treating that localhost
// placeholder as a "different host" made the stale panel secret win and
// every join token was rejected, even though the class had worked before.
// A genuinely external LiveKit is still honoured: a different public host
// in the panel wins, and so does a different panel API key.
func resolveSettings(dbURL, dbKey, dbSecret, envURL, envKey, envSecret string) (url, key, secret string) {
	dbHost, envHost := hostOf(dbURL), hostOf(envURL)
	sameKey := dbKey == "" || envKey == "" || dbKey == envKey
	relatedHost := dbHost == envHost || dbHost == "live."+envHost || envHost == "live."+dbHost
	bundled := envSecret != "" && sameKey &&
		(envURL == "" || dbURL == "" || relatedHost || isLocalHost(envHost) || isLocalHost(dbHost))
	if bundled {
		url = dbURL
		// The server address wins for the bundled deployment: it now points
		// at the same-origin /livekit proxy, while an old panel value may
		// still hold the broken live.<domain> address.
		if envURL != "" && !isLocalHost(envHost) {
			url = envURL
		}
		key = envKey
		if key == "" {
			key = dbKey
		}
		return url, key, envSecret
	}
	url, key, secret = dbURL, dbKey, dbSecret
	if url == "" {
		url = envURL
	}
	if key == "" {
		key = envKey
	}
	if secret == "" {
		secret = envSecret
	}
	return url, key, secret
}

func (s Store) settings(ctx context.Context, center string) (rawSettings, error) {
	var r rawSettings
	var enc []byte
	err := s.DB.QueryRowContext(ctx, `SELECT enabled,recording_enabled,url,api_key,api_secret_enc FROM online_class_settings WHERE center=$1`, center).
		Scan(&r.Enabled, &r.RecordingEnabled, &r.URL, &r.APIKey, &enc)
	if errors.Is(err, sql.ErrNoRows) {
		err = nil
	} else if err != nil {
		return r, err
	}
	dbSecret, err := decryptSecret(enc)
	if err != nil {
		// A corrupt/undecryptable panel secret must not take the class down
		// when the server environment has working credentials.
		if os.Getenv("LIVEKIT_API_SECRET") == "" {
			return r, err
		}
		dbSecret = ""
	}
	r.URL, r.APIKey, r.secret = resolveSettings(r.URL, r.APIKey, dbSecret,
		os.Getenv("LIVEKIT_URL"), os.Getenv("LIVEKIT_API_KEY"), os.Getenv("LIVEKIT_API_SECRET"))
	r.HasSecret = r.secret != ""
	r.Ready = r.URL != "" && r.APIKey != "" && r.secret != ""
	return r, nil
}

// Overview returns settings (admin only details), today's/upcoming sessions for
// the user. When disabled, non-admins get Disabled so nothing is visible.
func (s Store) Overview(ctx context.Context, hash []byte, center string) (map[string]any, error) {
	u, err := s.user(ctx, hash, center)
	if err != nil {
		return nil, err
	}
	st, err := s.settings(ctx, center)
	if err != nil {
		return nil, err
	}
	isAdmin := u.Role == "admin" && u.CanManage
	if !st.Enabled && !isAdmin {
		return nil, Disabled
	}
	out := map[string]any{"enabled": st.Enabled, "recordingEnabled": st.RecordingEnabled, "canManage": isAdmin, "role": u.Role, "name": u.Name}
	if isAdmin {
		out["settings"] = st.Settings
		out["health"] = healthCheck(ctx, st.URL)
		var log []map[string]any
		rows, err := s.DB.QueryContext(ctx, `SELECT display_name,role,room,joined_at,left_at FROM online_class_attendance WHERE center=$1 ORDER BY joined_at DESC LIMIT 50`, center)
		if err == nil {
			defer rows.Close()
			for rows.Next() {
				var name, role, room string
				var joined time.Time
				var left sql.NullTime
				if rows.Scan(&name, &role, &room, &joined, &left) == nil {
					item := map[string]any{"name": name, "role": role, "room": room, "joinedAt": joined}
					if left.Valid {
						item["leftAt"] = left.Time
					}
					log = append(log, item)
				}
			}
		}
		out["attendance"] = log
	}
	sessions, err := s.sessions(ctx, u, center)
	if err != nil {
		return nil, err
	}
	out["sessions"] = sessions
	return out, nil
}

func (s Store) sessions(ctx context.Context, u User, center string) ([]Session, error) {
	rows, err := s.DB.QueryContext(ctx, `SELECT ps.id::text,COALESCE(ps.snapshot->>'offeringTitle','کلاس'),COALESCE(ps.snapshot->>'classTitle',''),
	 ps.starts_at,ps.ends_at,
	 EXISTS(SELECT FROM calendar_published_instructors i WHERE i.center=ps.center AND i.session_id=ps.id AND i.account_id=$2)
	 FROM calendar_published_sessions ps
	 WHERE ps.center=$1 AND ps.state='scheduled' AND ps.ends_at>now()-interval '30 minutes' AND ps.starts_at<now()+interval '7 days'
	 AND ($3='admin'
	   OR EXISTS(SELECT FROM calendar_published_instructors i WHERE i.center=ps.center AND i.session_id=ps.id AND i.account_id=$2)
	   OR EXISTS(SELECT FROM calendar_published_students st WHERE st.center=ps.center AND st.session_id=ps.id AND st.account_id=$2))
	 ORDER BY ps.starts_at LIMIT 50`, center, u.AccountID, u.Role)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Session
	now := time.Now()
	for rows.Next() {
		var v Session
		if err := rows.Scan(&v.ID, &v.Title, &v.ClassTitle, &v.StartsAt, &v.EndsAt, &v.Teacher); err != nil {
			return nil, err
		}
		v.Joinable = now.After(v.StartsAt.Add(-15*time.Minute)) && now.Before(v.EndsAt.Add(30*time.Minute))
		out = append(out, v)
	}
	if out == nil {
		out = []Session{}
	}
	return out, rows.Err()
}

type SaveSettings struct {
	Enabled          bool   `json:"enabled"`
	RecordingEnabled bool   `json:"recordingEnabled"`
	URL              string `json:"url"`
	APIKey           string `json:"apiKey"`
	APISecret        string `json:"apiSecret"`
	// Reset clears panel URL/key/secret so server environment values apply.
	Reset bool `json:"reset"`
}

// Save is main-admin only (admin role + manage permission).
func (s Store) Save(ctx context.Context, hash []byte, center string, in SaveSettings) (Settings, error) {
	u, err := s.user(ctx, hash, center)
	if err != nil {
		return Settings{}, err
	}
	if u.Role != "admin" || !u.CanManage {
		return Settings{}, access.Denied
	}
	in.URL = strings.TrimSpace(in.URL)
	in.APIKey = strings.TrimSpace(in.APIKey)
	if in.Reset {
		in.URL, in.APIKey, in.APISecret = "", "", ""
	}
	if in.URL != "" && !strings.HasPrefix(in.URL, "wss://") && !strings.HasPrefix(in.URL, "ws://") {
		return Settings{}, Invalid
	}
	var enc []byte
	if strings.TrimSpace(in.APISecret) != "" {
		enc, err = encryptSecret(strings.TrimSpace(in.APISecret))
		if err != nil {
			return Settings{}, err
		}
	} else if in.Reset || (in.URL == "" && in.APIKey == "") {
		// Blank URL+key (or explicit reset) means "use server settings":
		// clear any stale panel secret instead of mixing it with env values.
		enc = nil
	} else {
		// keep existing secret
		_ = s.DB.QueryRowContext(ctx, `SELECT api_secret_enc FROM online_class_settings WHERE center=$1`, center).Scan(&enc)
	}
	_, err = s.DB.ExecContext(ctx, `INSERT INTO online_class_settings(center,enabled,recording_enabled,url,api_key,api_secret_enc,updated_by,updated_at)
	 VALUES($1,$2,$3,$4,$5,$6,$7,now()) ON CONFLICT(center) DO UPDATE SET enabled=$2,recording_enabled=$3,url=$4,api_key=$5,api_secret_enc=$6,updated_by=$7,updated_at=now()`,
		center, in.Enabled, in.RecordingEnabled, in.URL, in.APIKey, enc, u.Username)
	if err != nil {
		return Settings{}, err
	}
	st, err := s.settings(ctx, center)
	return st.Settings, err
}

func token(apiKey, secret, identity, name, room string, teacher bool) (string, error) {
	now := time.Now()
	claims := map[string]any{
		"iss": apiKey, "sub": identity, "name": name,
		"iat": now.Unix(), "nbf": now.Unix(), "exp": now.Add(3 * time.Hour).Unix(),
		"video": map[string]any{
			"room": room, "roomJoin": true,
			"canPublish": teacher, "canSubscribe": true, "canPublishData": true,
			"roomAdmin": teacher,
		},
		"metadata": map[string]any{"teacher": teacher},
	}
	// metadata must be a string in LiveKit
	meta, _ := json.Marshal(map[string]any{"teacher": teacher})
	claims["metadata"] = string(meta)
	header, _ := json.Marshal(map[string]string{"alg": "HS256", "typ": "JWT"})
	body, _ := json.Marshal(claims)
	enc := base64.RawURLEncoding.EncodeToString
	unsigned := enc(header) + "." + enc(body)
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(unsigned))
	return unsigned + "." + enc(mac.Sum(nil)), nil
}

type JoinResult struct {
	URL              string `json:"url"`
	Token            string `json:"token"`
	Room             string `json:"room"`
	Title            string `json:"title"`
	Teacher          bool   `json:"teacher"`
	SessionID        string `json:"sessionId,omitempty"`
	RecordingEnabled bool   `json:"recordingEnabled"`
	CanRecord        bool   `json:"canRecord"`
}

// Join issues a LiveKit token for a published session (or admin test room when sessionID=="test").
func (s Store) Join(ctx context.Context, hash []byte, center, sessionID string) (JoinResult, error) {
	u, err := s.user(ctx, hash, center)
	if err != nil {
		return JoinResult{}, err
	}
	st, err := s.settings(ctx, center)
	if err != nil {
		return JoinResult{}, err
	}
	isAdmin := u.Role == "admin" && u.CanManage
	if !st.Enabled && !isAdmin {
		return JoinResult{}, Disabled
	}
	if !st.Ready {
		return JoinResult{}, Invalid
	}
	room, title, teacher := "", "", false
	var sessID any
	if sessionID == "test" {
		if !isAdmin {
			return JoinResult{}, access.Denied
		}
		room, title, teacher = "arezo-"+center+"-test", "کلاس آزمایشی", true
	} else {
		var starts, ends time.Time
		var isTeacher, isStudent bool
		err = s.DB.QueryRowContext(ctx, `SELECT COALESCE(ps.snapshot->>'offeringTitle','کلاس'),ps.starts_at,ps.ends_at,
		 EXISTS(SELECT FROM calendar_published_instructors i WHERE i.center=ps.center AND i.session_id=ps.id AND i.account_id=$3),
		 EXISTS(SELECT FROM calendar_published_students st WHERE st.center=ps.center AND st.session_id=ps.id AND st.account_id=$3)
		 FROM calendar_published_sessions ps WHERE ps.center=$1 AND ps.id::text=$2 AND ps.state='scheduled'`,
			center, sessionID, u.AccountID).Scan(&title, &starts, &ends, &isTeacher, &isStudent)
		if errors.Is(err, sql.ErrNoRows) {
			return JoinResult{}, NotFound
		}
		if err != nil {
			return JoinResult{}, err
		}
		if u.Role != "admin" && !isTeacher && !isStudent {
			return JoinResult{}, access.Denied
		}
		now := time.Now()
		if now.Before(starts.Add(-15*time.Minute)) || now.After(ends.Add(30*time.Minute)) {
			return JoinResult{}, Invalid
		}
		teacher = isTeacher || u.Role == "admin"
		room = "arezo-" + center + "-" + sessionID
		sessID = sessionID
	}
	identity := fmt.Sprintf("%s-%d", center, u.AccountID)
	tok, err := token(st.APIKey, st.secret, identity, u.Name, room, teacher)
	if err != nil {
		return JoinResult{}, err
	}
	_, _ = s.DB.ExecContext(ctx, `INSERT INTO online_class_attendance(center,session_id,room,account_id,display_name,role) VALUES($1,$2,$3,$4,$5,$6)`,
		center, sessID, room, u.AccountID, u.Name, u.Role)
	return JoinResult{URL: st.URL, Token: tok, Room: room, Title: title, Teacher: teacher, SessionID: sessionID, RecordingEnabled: st.RecordingEnabled, CanRecord: teacher && (u.CanRecord || u.Role == "admin")}, nil
}

func (s Store) Leave(ctx context.Context, hash []byte, center, room string) error {
	u, err := s.user(ctx, hash, center)
	if err != nil {
		return err
	}
	_, err = s.DB.ExecContext(ctx, `UPDATE online_class_attendance SET left_at=now()
	 WHERE id=(SELECT id FROM online_class_attendance WHERE center=$1 AND room=$2 AND account_id=$3 AND left_at IS NULL ORDER BY joined_at DESC LIMIT 1)`,
		center, room, u.AccountID)
	return err
}

// healthCheck probes the bundled LiveKit over the internal network so the
// admin panel can tell "LiveKit container down" apart from "public address
// unreachable from the browser" (DNS/CDN/TLS), which look identical in the
// browser as a bare "Failed to fetch".
func healthCheck(ctx context.Context, publicURL string) map[string]any {
	internal := strings.TrimSuffix(os.Getenv("LIVEKIT_INTERNAL_URL"), "/")
	out := map[string]any{"publicUrl": publicURL, "internalUrl": internal, "internalOk": false, "detail": ""}
	if internal == "" {
		out["detail"] = "LIVEKIT_INTERNAL_URL تنظیم نشده است"
		return out
	}
	reqCtx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(reqCtx, http.MethodGet, internal+"/", nil)
	if err != nil {
		out["detail"] = err.Error()
		return out
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		out["detail"] = err.Error()
		return out
	}
	defer resp.Body.Close()
	out["internalOk"] = resp.StatusCode < 500
	out["detail"] = resp.Status
	return out
}
