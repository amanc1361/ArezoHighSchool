package questiontype

import (
	"encoding/json"
	"strings"
)

type TextPart struct {
	ID        string `json:"id"`
	Label     string `json:"label"`
	Points100 int    `json:"points100"`
}
type TextBody struct {
	Parts []TextPart `json:"parts"`
}
type TextKey struct {
	Accepted map[string][]string `json:"accepted"`
}
type TextAnswer struct {
	Values map[string]string `json:"values"`
}
type textParts struct {
	body     TextBody
	accepted map[string]map[string]bool
	points   map[string]int
}

// Explicit, deterministic equivalence only: case, surrounding/repeated whitespace,
// Persian/Arabic yeh and kaf, and decimal digit scripts. No fuzzy matching.
func normalized(s string) string {
	s = strings.NewReplacer("ي", "ی", "ك", "ک", "۰", "0", "۱", "1", "۲", "2", "۳", "3", "۴", "4", "۵", "5", "۶", "6", "۷", "7", "۸", "8", "۹", "9", "٠", "0", "١", "1", "٢", "2", "٣", "3", "٤", "4", "٥", "5", "٦", "6", "٧", "7", "٨", "8", "٩", "9").Replace(s)
	return strings.ToLower(strings.Join(strings.Fields(s), " "))
}
func parseTextParts(s Spec) (definition, error) {
	d := &textParts{accepted: map[string]map[string]bool{}, points: map[string]int{}}
	var key TextKey
	if decode(s.Body, &d.body) != nil || decode(s.Key, &key) != nil {
		return nil, Invalid
	}
	if len(d.body.Parts) < 1 || len(d.body.Parts) > 30 || (s.Kind == ShortAnswer && len(d.body.Parts) != 1) || len(key.Accepted) != len(d.body.Parts) {
		return nil, Invalid
	}
	total := 0
	for _, p := range d.body.Parts {
		equivalents, ok := key.Accepted[p.ID]
		if !ok || len(equivalents) < 1 || len(equivalents) > 30 || !id(p.ID) || !text(p.Label, 1000) || p.Points100 < 1 || p.Points100 > 100000 || d.points[p.ID] != 0 {
			return nil, Invalid
		}
		d.points[p.ID] = p.Points100
		d.accepted[p.ID] = map[string]bool{}
		total += p.Points100
		for _, v := range equivalents {
			if !text(v, 4000) {
				return nil, Invalid
			}
			n := normalized(v)
			if d.accepted[p.ID][n] {
				return nil, Invalid
			}
			d.accepted[p.ID][n] = true
		}
	}
	if total != s.Points100 {
		return nil, Invalid
	}
	return d, nil
}
func (d *textParts) public() any {
	b := d.body
	b.Parts = append([]TextPart(nil), b.Parts...)
	return b
}
func (d *textParts) grade(raw json.RawMessage) (Result, error) {
	var a TextAnswer
	if decode(raw, &a) != nil {
		return Result{}, Invalid
	}
	score := 0
	for k, v := range a.Values {
		p, ok := d.points[k]
		if !ok || len(v) > 4000 {
			return Result{}, Invalid
		}
		if d.accepted[k][normalized(v)] {
			score += p
		}
	}
	return scored(score), nil
}
