package questiontype

import (
	"encoding/json"
	"unicode/utf8"
)

type WrittenBody struct {
	MaxCharacters int `json:"maxCharacters"`
	MaxFiles      int `json:"maxFiles"`
}
type Criterion struct {
	ID        string `json:"id"`
	Title     string `json:"title"`
	Points100 int    `json:"points100"`
	Guide     string `json:"guide"`
}
type WrittenKey struct {
	ModelResponse string      `json:"modelResponse"`
	Criteria      []Criterion `json:"criteria"`
}
type WrittenAnswer struct {
	Text    string   `json:"text"`
	FileIDs []string `json:"fileIds"`
}
type written struct {
	body WrittenBody
	key  WrittenKey
	kind Kind
}

func parseWritten(s Spec) (definition, error) {
	d := &written{kind: s.Kind}
	if decode(s.Body, &d.body) != nil || decode(s.Key, &d.key) != nil {
		return nil, Invalid
	}
	if d.body.MaxCharacters < 0 || d.body.MaxCharacters > 100000 || d.body.MaxFiles < 0 || d.body.MaxFiles > 5 || len(d.key.ModelResponse) > 20000 || len(d.key.Criteria) < 1 || len(d.key.Criteria) > 30 {
		return nil, Invalid
	}
	if s.Kind == Essay && (d.body.MaxCharacters < 1 || d.body.MaxFiles != 0) {
		return nil, Invalid
	}
	if (s.Kind == File || s.Kind == Artwork) && d.body.MaxFiles < 1 {
		return nil, Invalid
	}
	total := 0
	seen := map[string]bool{}
	for _, p := range d.key.Criteria {
		if !id(p.ID) || !text(p.Title, 1000) || p.Points100 < 1 || p.Points100 > 100000 || len(p.Guide) > 4000 || seen[p.ID] {
			return nil, Invalid
		}
		seen[p.ID] = true
		total += p.Points100
	}
	if total != s.Points100 {
		return nil, Invalid
	}
	return d, nil
}
func (d *written) public() any { return d.body }
func (d *written) grade(raw json.RawMessage) (Result, error) {
	var a WrittenAnswer
	if decode(raw, &a) != nil || utf8.RuneCountInString(a.Text) > d.body.MaxCharacters || len(a.FileIDs) > d.body.MaxFiles {
		return Result{}, Invalid
	}
	seen := map[string]bool{}
	for _, f := range a.FileIDs {
		if !fileID(f) || seen[f] {
			return Result{}, Invalid
		}
		seen[f] = true
	}
	// Ownership, MIME, size and availability are checked by the resource service,
	// under the attempt's authority, before accepting these private file IDs.
	return pending(), nil
}
func fileID(s string) bool {
	if len(s) != 36 {
		return false
	}
	for i, c := range s {
		if i == 8 || i == 13 || i == 18 || i == 23 {
			if c != '-' {
				return false
			}
		} else if !((c >= '0' && c <= '9') || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F')) {
			return false
		}
	}
	return true
}

// Assess requires every criterion explicitly, including zero, and no unknown
// criterion. Calling it is a separate authorized manual-grading operation.
func (q Question) Assess(scores map[string]int) (Result, error) {
	d, ok := q.format.(*written)
	if !ok || len(scores) != len(d.key.Criteria) {
		return Result{}, Invalid
	}
	total := 0
	for _, c := range d.key.Criteria {
		n, exists := scores[c.ID]
		if !exists || n < 0 || n > c.Points100 {
			return Result{}, Invalid
		}
		total += n
	}
	return scored(total), nil
}
