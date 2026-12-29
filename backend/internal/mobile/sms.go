package mobile

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"
)

type Settings struct {
	Username string `json:"username"`
	Sender   string `json:"sender"`
	Provider string `json:"provider"`
	Template string `json:"template"`
	HasKey   bool   `json:"hasKey"`
	Revision int64  `json:"revision"`
	Local    bool   `json:"local"`
}
type SettingsChange struct {
	Username string  `json:"username"`
	Sender   *string `json:"sender"`
	Provider string  `json:"provider"`
	Template string  `json:"template"`
	Key      string  `json:"key"`
	Revision int64   `json:"revision"`
}

func (s *Service) adminTransaction(ctx context.Context, token string) (*sql.Tx, string, error) {
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return nil, "", err
	}
	var actor string
	err = tx.QueryRowContext(ctx, `SELECT a.username FROM sessions s JOIN memberships m USING(account_id,center) JOIN accounts a ON a.id=s.account_id WHERE s.token_hash=$1 AND s.expires_at>now() AND m.deleted_at IS NULL AND m.active AND ((m.role='admin' AND a.username=$2) OR EXISTS(SELECT FROM effective_permissions ep WHERE ep.account_id=m.account_id AND ep.center=m.center AND ep.code='sms.manage')) FOR SHARE OF m`, sessionHash(token), s.admin).Scan(&actor)
	if err != nil {
		tx.Rollback()
		if err == sql.ErrNoRows {
			return nil, "", Denied
		}
		return nil, "", err
	}
	return tx, actor, nil
}
func (s *Service) Settings(ctx context.Context, token string) (Settings, error) {
	v := Settings{Local: s.Local}
	tx, _, err := s.adminTransaction(ctx, token)
	if err != nil {
		return v, err
	}
	defer tx.Rollback()
	err = tx.QueryRowContext(ctx, "SELECT username,sender,provider,template,secret IS NOT NULL,revision FROM sms_settings").Scan(&v.Username, &v.Sender, &v.Provider, &v.Template, &v.HasKey, &v.Revision)
	return v, err
}

var templatePattern = regexp.MustCompile("^[A-Za-z0-9-]{1,80}$")

func (s *Service) SaveSettings(ctx context.Context, token string, p SettingsChange) error {
	tx, actor, err := s.adminTransaction(ctx, token)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if p.Provider != "off" && p.Provider != "kavenegar" && p.Provider != "negaresh" && !(p.Provider == "local" && s.Local) {
		return Invalid
	}
	if p.Sender != nil && (len(*p.Sender) > 20 || strings.Trim(*p.Sender, "0123456789") != "") {
		return Invalid
	}
	var secret []byte
	var revision int64
	if err = tx.QueryRowContext(ctx, "SELECT secret,revision FROM sms_settings FOR UPDATE").Scan(&secret, &revision); err != nil {
		return err
	}
	if revision != p.Revision {
		return Conflict
	}
	p.Username = strings.TrimSpace(p.Username)
	if len(p.Username) > 120 || strings.ContainsAny(p.Username, " \r\n\t") {
		return Invalid
	}
	if p.Key != "" {
		// Kavenegar keys go in a URL path; Negaresh passwords go in a JSON body.
		if len(p.Key) > 512 || strings.ContainsAny(p.Key, "\r\n") || (p.Provider == "kavenegar" && strings.ContainsAny(p.Key, "/ \t?#")) {
			return Invalid
		}
		secret, err = s.seal(p.Key)
		if err != nil {
			return err
		}
	}
	if p.Provider == "kavenegar" && (!templatePattern.MatchString(p.Template) || len(secret) == 0) {
		return Invalid
	}
	if p.Provider == "negaresh" && (p.Username == "" || len(secret) == 0) {
		return Invalid
	}
	_, err = tx.ExecContext(ctx, `UPDATE sms_settings
 SET provider=$1,template=$2,secret=$3,sender=COALESCE($5,sender),username=$6,
     otp_revision=CASE WHEN provider<>$1 OR template<>$2 OR secret IS DISTINCT FROM $3 OR username<>$6
                       THEN revision+1 ELSE otp_revision END,
     revision=revision+1,updated_by=$4,updated_at=now()`, p.Provider, p.Template, secret, actor, p.Sender, p.Username)
	if err != nil {
		return err
	}
	return tx.Commit()
}

var client = &http.Client{Timeout: 8 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}

func send(ctx context.Context, key, template, phone, code string) error {
	body := url.Values{"template": {template}, "receptor": {phone}, "token": {code}}
	req, err := http.NewRequestWithContext(ctx, "POST", "https://api.kavenegar.com/v1/"+url.PathEscape(key)+"/verify/lookup.json", strings.NewReader(body.Encode()))
	if err != nil {
		return Unavailable
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	res, err := client.Do(req)
	if err != nil {
		return Unavailable
	}
	defer res.Body.Close()
	var reply struct{ Return struct{ Status int } }
	if res.StatusCode != 200 || json.NewDecoder(io.LimitReader(res.Body, 65536)).Decode(&reply) != nil || reply.Return.Status != 200 {
		return Unavailable
	}
	return nil
}
func (s *Service) Dispatch(ctx context.Context) error {
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var id, phone, provider, template, username, centerTitle string
	var payload, secret []byte
	var valid bool
	var tries int
	err = tx.QueryRowContext(ctx, `SELECT r.id,r.mobile,q.provider,q.payload,q.tries,v.template,v.secret,v.username,COALESCE((SELECT title FROM centers WHERE slug=r.center),''),NOT r.used AND r.expires>now() AND q.settings_revision=v.otp_revision AND q.provider=v.provider FROM sms_queue q JOIN otp_requests r ON r.id=q.request_id CROSS JOIN sms_settings v WHERE q.state='pending' AND q.due<=now() ORDER BY q.due LIMIT 1 FOR UPDATE OF q SKIP LOCKED`).Scan(&id, &phone, &provider, &payload, &tries, &template, &secret, &username, &centerTitle, &valid)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	state := "cancelled"
	if valid {
		code, e := s.open(payload)
		if e != nil {
			return e
		}
		switch {
		case provider == "local" && s.Local:
			log.Printf("LOCAL SMS %s %s", id, code)
			state = "simulated"
		case provider == "negaresh":
			password, e := s.open(secret)
			if e != nil {
				return e
			}
			bodyID, values, mapped := s.resolveTemplate(ctx, "otp", map[string]string{"code": code, "center": centerTitle})
			if !mapped {
				// No OTP template mapped yet; do not guess a panel code.
				state = "failed"
			} else if st, _, _ := payamakTemplate(ctx, username, password, phone, bodyID, values); st == "accepted" {
				state = "accepted"
			} else if st == "failed" && tries < 2 {
				state = "pending"
			} else {
				state = "failed"
			}
		case provider == "kavenegar":
			key, e := s.open(secret)
			if e != nil {
				return e
			}
			if send(ctx, key, template, phone, code) == nil {
				state = "accepted"
			} else if tries < 2 {
				state = "pending"
			} else {
				state = "failed"
			}
		}
	}
	_, err = tx.ExecContext(ctx, "UPDATE sms_queue SET state=$2,tries=tries+1,due=now()+interval '20 seconds',payload=CASE WHEN $2='pending' THEN payload ELSE NULL END WHERE request_id=$1", id, state)
	if err != nil {
		return err
	}
	return tx.Commit()
}
