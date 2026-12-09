package questiontype

import "encoding/json"

type TruthPart struct {
	ID        string `json:"id"`
	Text      string `json:"text"`
	Points100 int    `json:"points100"`
}
type TruthBody struct {
	Parts []TruthPart `json:"parts"`
}
type TruthKey struct {
	Correct map[string]*bool `json:"correct"`
}

// A missing map entry is unanswered; false is an explicit answer.
type TruthAnswer struct {
	Values map[string]*bool `json:"values"`
}
type truth struct {
	body    TruthBody
	key     TruthKey
	allowed map[string]int
}

func parseTruth(s Spec, multi bool) (definition, error) {
	d := &truth{allowed: map[string]int{}}
	if decode(s.Body, &d.body) != nil || decode(s.Key, &d.key) != nil {
		return nil, Invalid
	}
	if len(d.body.Parts) < 1 || len(d.body.Parts) > 30 || (!multi && len(d.body.Parts) != 1) || len(d.key.Correct) != len(d.body.Parts) {
		return nil, Invalid
	}
	total := 0
	for _, p := range d.body.Parts {
		value, ok := d.key.Correct[p.ID]
		if !id(p.ID) || !text(p.Text, 4000) || p.Points100 < 1 || p.Points100 > 100000 || d.allowed[p.ID] != 0 || !ok || value == nil {
			return nil, Invalid
		}
		d.allowed[p.ID] = p.Points100
		total += p.Points100
	}
	if total != s.Points100 {
		return nil, Invalid
	}
	return d, nil
}
func (d *truth) public() any { b := d.body; b.Parts = append([]TruthPart(nil), b.Parts...); return b }
func (d *truth) grade(raw json.RawMessage) (Result, error) {
	var a TruthAnswer
	if decode(raw, &a) != nil {
		return Result{}, Invalid
	}
	score := 0
	for k, v := range a.Values {
		p, ok := d.allowed[k]
		if !ok || v == nil {
			return Result{}, Invalid
		}
		if *v == *d.key.Correct[k] {
			score += p
		}
	}
	return scored(score), nil
}
