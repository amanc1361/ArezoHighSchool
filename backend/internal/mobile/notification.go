package mobile

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"strings"
)

// SendNotification is independent of OTP. With Negaresh, an event mapped to a
// panel template is sent through BaseServiceNumber with ordered variables;
// unmapped events fall back to free text from the sender line. A transport
// timeout is uncertain and must not be blindly retried.
// Returns (state, providerID, providerDetail).
func (s *Service) SendNotification(ctx context.Context, phone, message, kind string, values map[string]string) (string, string, string) {
	var provider, sender, username string
	var secret []byte
	if e := s.DB.QueryRowContext(ctx, "SELECT provider,secret,sender,username FROM sms_settings").Scan(&provider, &secret, &sender, &username); e != nil {
		return "blocked", "", ""
	}
	if provider == "local" && s.Local {
		return "simulated", "", ""
	}
	if len(secret) == 0 {
		return "blocked", "", ""
	}
	credential, e := s.open(secret)
	if e != nil {
		return "blocked", "", ""
	}
	if provider == "negaresh" {
		if username == "" {
			return "blocked", "", ""
		}
		if bodyID, vars, mapped := s.resolveTemplate(ctx, kind, values); mapped {
			return payamakTemplate(ctx, username, credential, phone, bodyID, vars)
		}
		if sender == "" {
			return "blocked", "", "برای این رویداد قالب پیامکی وصل نشده و خط ارسال هم تنظیم نیست."
		}
		return payamakFreeText(ctx, username, credential, sender, phone, message)
	}
	if provider != "kavenegar" || sender == "" {
		return "blocked", "", ""
	}
	body := url.Values{"sender": {sender}, "receptor": {phone}, "message": {message}}
	req, e := http.NewRequestWithContext(ctx, "POST", "https://api.kavenegar.com/v1/"+url.PathEscape(credential)+"/sms/send.json", strings.NewReader(body.Encode()))
	if e != nil {
		return "blocked", "", ""
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	res, e := client.Do(req)
	if e != nil {
		return "uncertain", "", ""
	}
	defer res.Body.Close()
	var reply struct {
		Return  struct{ Status int }
		Entries []struct {
			MessageID json.Number `json:"messageid"`
		}
	}
	if json.NewDecoder(io.LimitReader(res.Body, 65536)).Decode(&reply) != nil {
		return "uncertain", "", ""
	}
	if res.StatusCode == 200 && reply.Return.Status == 200 && len(reply.Entries) > 0 {
		return "accepted", reply.Entries[0].MessageID.String(), ""
	}
	if res.StatusCode >= 500 || reply.Return.Status == 0 {
		return "uncertain", "", ""
	}
	return "failed", "", ""
}
