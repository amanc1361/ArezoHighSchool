package questions

import (
	"arezo/internal/questions/questiontype"
	"database/sql"
	"encoding/json"
	"strings"
)

// formatContent projects the structured single-choice format into the legacy
// fields consumed by existing exams. Other formats have no legacy answer key.
func formatContent(c Command) (Content, sql.NullInt64, error) {
	p := c.Content
	if p.Kind == "" {
		if p.FormatVersion != 0 || len(p.Body) != 0 || len(c.StructuredKey) != 0 || len(p.Choices) < 2 || len(p.Choices) > 8 || c.Key < 0 || c.Key >= len(p.Choices) {
			return p, sql.NullInt64{}, Invalid
		}
		for _, v := range p.Choices {
			if strings.TrimSpace(v) == "" || len(v) > 4000 {
				return p, sql.NullInt64{}, Invalid
			}
		}
		return p, sql.NullInt64{Int64: int64(c.Key), Valid: true}, nil
	}
	q, e := questiontype.Parse(questiontype.Spec{Version: p.FormatVersion, Kind: p.Kind, Prompt: p.Prompt, Points100: p.Points100, Body: p.Body, Key: c.StructuredKey})
	if e != nil {
		return p, sql.NullInt64{}, Invalid
	}
	body := q.Public().Body
	p.Body, e = json.Marshal(body)
	if e != nil {
		return p, sql.NullInt64{}, e
	}
	p.Choices = []string{}
	p.FixedOptions = false
	legacy := sql.NullInt64{}
	if b, ok := body.(questiontype.ChoiceBody); ok && p.Kind == questiontype.SingleChoice {
		var key questiontype.ChoiceKey
		if e = json.Unmarshal(c.StructuredKey, &key); e != nil {
			return p, legacy, e
		}
		for i, o := range b.Options {
			p.Choices = append(p.Choices, o.Text)
			if o.ID == key.Correct[0] {
				legacy = sql.NullInt64{Int64: int64(i), Valid: true}
			}
		}
		p.FixedOptions = b.FixedOrder
	}
	return p, legacy, nil
}
