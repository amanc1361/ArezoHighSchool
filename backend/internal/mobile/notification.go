package mobile

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"strings"
)

// SendNotification is independent of OTP: free-text SMS, never a verification token.
// A transport timeout is uncertain and must not be blindly retried.
func (s *Service) SendNotification(ctx context.Context, phone, message string) (string, string) {
	var provider, sender string
	var secret []byte
	if e := s.DB.QueryRowContext(ctx, "SELECT provider,secret,sender FROM sms_settings").Scan(&provider, &secret, &sender); e != nil {
		return "blocked", ""
	}
	if provider == "local" && s.Local {
		return "simulated", ""
	}
	if provider != "kavenegar" || len(secret) == 0 || sender == "" {
		return "blocked", ""
	}
	key, e := s.open(secret)
	if e != nil {
		return "blocked", ""
	}
	body := url.Values{"sender": {sender}, "receptor": {phone}, "message": {message}}
	req, e := http.NewRequestWithContext(ctx, "POST", "https://api.kavenegar.com/v1/"+url.PathEscape(key)+"/sms/send.json", strings.NewReader(body.Encode()))
	if e != nil {
		return "blocked", ""
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	res, e := client.Do(req)
	if e != nil {
		return "uncertain", ""
	}
	defer res.Body.Close()
	var reply struct {
		Return  struct{ Status int }
		Entries []struct {
			MessageID json.Number `json:"messageid"`
		}
	}
	if json.NewDecoder(io.LimitReader(res.Body, 65536)).Decode(&reply) != nil {
		return "uncertain", ""
	}
	if res.StatusCode == 200 && reply.Return.Status == 200 && len(reply.Entries) > 0 {
		return "accepted", reply.Entries[0].MessageID.String()
	}
	if res.StatusCode >= 500 || reply.Return.Status == 0 {
		return "uncertain", ""
	}
	return "failed", ""
}
