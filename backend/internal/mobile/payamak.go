package mobile

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
)

// Negaresh Payamak (payamak-panel.com) REST API.
// Template send: POST /api/SendSMS/BaseServiceNumber
//   {username,password,text,to,bodyId} where text is the template variables
//   joined by ';' in order. Free-text send: POST /api/SendSMS/SendSMS
//   {username,password,to,from,text,isflash}.
// Both reply {Value,RetStatus,StrRetStatus}; RetStatus 1 means accepted and
// Value carries the provider message id. Credentials travel in the JSON body
// only and are never logged.
var payamakBaseURL = "https://rest.payamak-panel.com"

type payamakReply struct {
	Value        json.RawMessage `json:"Value"`
	RetStatus    int             `json:"RetStatus"`
	StrRetStatus string          `json:"StrRetStatus"`
}

func (r payamakReply) messageID() string {
	var s string
	if json.Unmarshal(r.Value, &s) == nil {
		return s
	}
	return strings.Trim(string(r.Value), `"`)
}

// payamakPost returns (state, providerID, detail). A transport error is
// "uncertain" because the panel may already have accepted the message.
func payamakPost(ctx context.Context, path string, payload any) (string, string, string) {
	raw, err := json.Marshal(payload)
	if err != nil {
		return "blocked", "", ""
	}
	req, err := http.NewRequestWithContext(ctx, "POST", payamakBaseURL+path, bytes.NewReader(raw))
	if err != nil {
		return "blocked", "", ""
	}
	req.Header.Set("Content-Type", "application/json; charset=utf-8")
	res, err := client.Do(req)
	if err != nil {
		return "uncertain", "", "ارتباط با پنل پیامک برقرار نشد؛ نتیجهٔ ارسال نامشخص است."
	}
	defer res.Body.Close()
	var reply payamakReply
	if json.NewDecoder(io.LimitReader(res.Body, 65536)).Decode(&reply) != nil {
		return "uncertain", "", "پاسخ پنل پیامک خوانا نبود؛ نتیجهٔ ارسال نامشخص است."
	}
	detail := fmt.Sprintf("پاسخ پنل نگرش: RetStatus=%d %s", reply.RetStatus, reply.StrRetStatus)
	if res.StatusCode == 200 && reply.RetStatus == 1 {
		return "accepted", reply.messageID(), detail
	}
	if res.StatusCode >= 500 {
		return "uncertain", "", detail
	}
	return "failed", reply.messageID(), detail
}

func payamakTemplate(ctx context.Context, username, password, phone string, bodyID int64, variables []string) (string, string, string) {
	// ';' is the variable separator in the panel; it must not appear inside a value.
	clean := make([]string, len(variables))
	for i, v := range variables {
		clean[i] = strings.ReplaceAll(strings.TrimSpace(v), ";", "؛")
	}
	return payamakPost(ctx, "/api/SendSMS/BaseServiceNumber", map[string]any{
		"username": username,
		"password": password,
		"text":     strings.Join(clean, ";"),
		"to":       phone,
		"bodyId":   bodyID,
	})
}

func payamakFreeText(ctx context.Context, username, password, sender, phone, message string) (string, string, string) {
	return payamakPost(ctx, "/api/SendSMS/SendSMS", map[string]any{
		"username": username,
		"password": password,
		"to":       phone,
		"from":     sender,
		"text":     message,
		"isflash":  false,
	})
}
