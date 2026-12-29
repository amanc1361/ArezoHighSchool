package mobile

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"regexp"
	"strings"
)

// SmsTemplate mirrors a template defined in the SMS panel. The admin copies
// the panel text (with {0}/{نام} placeholders) and the panel bodyId here, so
// changing a template never needs a code change.
type SmsTemplate struct {
	ID        string   `json:"id"`
	Name      string   `json:"name"`
	BodyID    int64    `json:"bodyId"`
	Body      string   `json:"body"`
	Variables []string `json:"variables"`
}
type TemplateMapping struct {
	EventKind       string   `json:"eventKind"`
	TemplateID      string   `json:"templateId"`
	VariableSources []string `json:"variableSources"`
}

// VariableSources an admin may bind to a template variable, in order.
var VariableSources = []string{"code", "event", "center", "date", "recipient", "subject", "title", "body"}

var placeholderPattern = regexp.MustCompile(`\{([^{}]+)\}`)

// TemplateVariables extracts ordered unique placeholder names from panel text.
func TemplateVariables(body string) []string {
	seen := map[string]bool{}
	out := []string{}
	for _, m := range placeholderPattern.FindAllStringSubmatch(body, -1) {
		name := strings.TrimSpace(m[1])
		if name != "" && !seen[name] {
			seen[name] = true
			out = append(out, name)
		}
	}
	return out
}

func (t *SmsTemplate) validate() error {
	t.Name = strings.TrimSpace(t.Name)
	t.Body = strings.TrimSpace(t.Body)
	if t.Name == "" || len([]rune(t.Name)) > 120 || t.BodyID <= 0 || len([]rune(t.Body)) > 2000 {
		return Invalid
	}
	if len(t.Variables) == 0 {
		t.Variables = TemplateVariables(t.Body)
	}
	if len(t.Variables) > 10 {
		return Invalid
	}
	for i, v := range t.Variables {
		t.Variables[i] = strings.TrimSpace(v)
		if t.Variables[i] == "" || len([]rune(t.Variables[i])) > 60 {
			return Invalid
		}
	}
	return nil
}

func (s *Service) Templates(ctx context.Context, token string) ([]SmsTemplate, error) {
	tx, _, err := s.adminTransaction(ctx, token)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	rows, err := tx.QueryContext(ctx, "SELECT id::text,name,body_id,body,variables FROM sms_templates ORDER BY created_at")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []SmsTemplate{}
	for rows.Next() {
		var t SmsTemplate
		var raw []byte
		if err = rows.Scan(&t.ID, &t.Name, &t.BodyID, &t.Body, &raw); err != nil {
			return nil, err
		}
		_ = json.Unmarshal(raw, &t.Variables)
		if t.Variables == nil {
			t.Variables = []string{}
		}
		out = append(out, t)
	}
	return out, rows.Err()
}

func (s *Service) SaveTemplate(ctx context.Context, token string, t SmsTemplate) (SmsTemplate, error) {
	if err := t.validate(); err != nil {
		return t, err
	}
	tx, actor, err := s.adminTransaction(ctx, token)
	if err != nil {
		return t, err
	}
	defer tx.Rollback()
	raw, _ := json.Marshal(t.Variables)
	if t.ID == "" {
		err = tx.QueryRowContext(ctx, "INSERT INTO sms_templates(name,body_id,body,variables,updated_by) VALUES($1,$2,$3,$4,$5) RETURNING id::text", t.Name, t.BodyID, t.Body, raw, actor).Scan(&t.ID)
	} else {
		var id string
		err = tx.QueryRowContext(ctx, "UPDATE sms_templates SET name=$2,body_id=$3,body=$4,variables=$5,updated_by=$6,updated_at=now() WHERE id::text=$1 RETURNING id::text", t.ID, t.Name, t.BodyID, t.Body, raw, actor).Scan(&id)
		if errors.Is(err, sql.ErrNoRows) {
			return t, Denied
		}
	}
	if err != nil {
		if strings.Contains(err.Error(), "sms_templates_body_id_idx") {
			return t, Conflict
		}
		return t, err
	}
	return t, tx.Commit()
}

func (s *Service) DeleteTemplate(ctx context.Context, token, id string) error {
	tx, _, err := s.adminTransaction(ctx, token)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	res, err := tx.ExecContext(ctx, "DELETE FROM sms_templates WHERE id::text=$1", id)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return Denied
	}
	return tx.Commit()
}

func (s *Service) Mappings(ctx context.Context, token string) ([]TemplateMapping, error) {
	tx, _, err := s.adminTransaction(ctx, token)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	rows, err := tx.QueryContext(ctx, "SELECT event_kind,template_id::text,variable_sources FROM sms_template_mappings ORDER BY event_kind")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []TemplateMapping{}
	for rows.Next() {
		var m TemplateMapping
		var raw []byte
		if err = rows.Scan(&m.EventKind, &m.TemplateID, &raw); err != nil {
			return nil, err
		}
		_ = json.Unmarshal(raw, &m.VariableSources)
		if m.VariableSources == nil {
			m.VariableSources = []string{}
		}
		out = append(out, m)
	}
	return out, rows.Err()
}

// SaveMapping binds one outgoing kind ('otp' or a notification kind) to a
// template. An empty TemplateID removes the mapping (free-text fallback).
func (s *Service) SaveMapping(ctx context.Context, token string, m TemplateMapping) error {
	m.EventKind = strings.TrimSpace(m.EventKind)
	if m.EventKind == "" || len(m.EventKind) > 80 || len(m.VariableSources) > 10 {
		return Invalid
	}
	for _, src := range m.VariableSources {
		if strings.HasPrefix(src, "fixed:") {
			if len([]rune(src)) > 200 {
				return Invalid
			}
			continue
		}
		ok := false
		for _, allowed := range VariableSources {
			ok = ok || src == allowed
		}
		if !ok {
			return Invalid
		}
	}
	tx, actor, err := s.adminTransaction(ctx, token)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if m.EventKind != "otp" {
		var known bool
		if err = tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT FROM notification_catalog WHERE kind=$1)", m.EventKind).Scan(&known); err != nil {
			return err
		}
		if !known {
			return Invalid
		}
	}
	if m.TemplateID == "" {
		_, err = tx.ExecContext(ctx, "DELETE FROM sms_template_mappings WHERE event_kind=$1", m.EventKind)
	} else {
		raw, _ := json.Marshal(m.VariableSources)
		_, err = tx.ExecContext(ctx, `INSERT INTO sms_template_mappings(event_kind,template_id,variable_sources,updated_by)
		 SELECT $1,id,$3,$4 FROM sms_templates WHERE id::text=$2
		 ON CONFLICT(event_kind) DO UPDATE SET template_id=EXCLUDED.template_id,variable_sources=EXCLUDED.variable_sources,updated_by=EXCLUDED.updated_by,updated_at=now()`,
			m.EventKind, m.TemplateID, raw, actor)
	}
	if err != nil {
		return err
	}
	return tx.Commit()
}

// resolveTemplate returns the mapped template bodyId and ordered values.
func (s *Service) resolveTemplate(ctx context.Context, kind string, values map[string]string) (int64, []string, bool) {
	var bodyID int64
	var raw []byte
	err := s.DB.QueryRowContext(ctx, `SELECT t.body_id,m.variable_sources FROM sms_template_mappings m
	 JOIN sms_templates t ON t.id=m.template_id WHERE m.event_kind=$1`, kind).Scan(&bodyID, &raw)
	if err != nil {
		return 0, nil, false
	}
	var sources []string
	_ = json.Unmarshal(raw, &sources)
	out := make([]string, len(sources))
	for i, src := range sources {
		if strings.HasPrefix(src, "fixed:") {
			out[i] = strings.TrimPrefix(src, "fixed:")
		} else {
			out[i] = values[src]
		}
	}
	return bodyID, out, true
}

type TemplateTest struct {
	Phone  string   `json:"phone"`
	Values []string `json:"values"`
}
type TemplateTestResult struct {
	State      string `json:"state"`
	ProviderID string `json:"providerId"`
	Detail     string `json:"detail"`
}

// TestTemplate sends one real (or simulated) message through a template so
// the admin can verify panel code and variable order before mapping it.
func (s *Service) TestTemplate(ctx context.Context, token, id string, p TemplateTest) (TemplateTestResult, error) {
	phone := Phone(p.Phone)
	if phone == "" || len(p.Values) > 10 {
		return TemplateTestResult{}, Invalid
	}
	tx, _, err := s.adminTransaction(ctx, token)
	if err != nil {
		return TemplateTestResult{}, err
	}
	defer tx.Rollback()
	var bodyID int64
	var provider, username string
	var secret []byte
	err = tx.QueryRowContext(ctx, `SELECT t.body_id,v.provider,v.username,v.secret FROM sms_templates t
	 CROSS JOIN sms_settings v WHERE t.id::text=$1`, id).Scan(&bodyID, &provider, &username, &secret)
	if errors.Is(err, sql.ErrNoRows) {
		return TemplateTestResult{}, Denied
	}
	if err != nil {
		return TemplateTestResult{}, err
	}
	if provider == "local" && s.Local {
		return TemplateTestResult{State: "simulated", Detail: "شبیه‌ساز محلی؛ پیامکی ارسال نشد."}, nil
	}
	if provider != "negaresh" || username == "" || len(secret) == 0 {
		return TemplateTestResult{State: "blocked", Detail: "ابتدا سرویس نگرش، نام کاربری و رمز عبور پنل را ذخیره کنید."}, nil
	}
	password, err := s.open(secret)
	if err != nil {
		return TemplateTestResult{}, err
	}
	state, providerID, detail := payamakTemplate(ctx, username, password, phone, bodyID, p.Values)
	return TemplateTestResult{State: state, ProviderID: providerID, Detail: detail}, nil
}
