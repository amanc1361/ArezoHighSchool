// Package questiontype defines versioned question formats independently of HTTP,
// persistence and exam policy. Public data and private marking data never share a DTO.
package questiontype

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"strings"
)

type Kind string

const (
	SingleChoice   Kind = "single_choice"
	MultipleChoice Kind = "multiple_choice"
	TrueFalse      Kind = "true_false"
	TrueFalseSet   Kind = "true_false_set"
	FillBlanks     Kind = "fill_blanks"
	ShortAnswer    Kind = "short_answer"
	Essay          Kind = "essay"
	File           Kind = "file"
	Artwork        Kind = "artwork"
	Matching       Kind = "matching"
)

var Invalid = errors.New("invalid question format or answer")

// Spec is private authoring data, never a candidate response.
type Spec struct {
	Version   int             `json:"version"`
	Kind      Kind            `json:"kind"`
	Prompt    string          `json:"prompt"`
	Points100 int             `json:"points100"`
	Body      json.RawMessage `json:"body"`
	Key       json.RawMessage `json:"key"`
}

// Public deliberately has no key, equivalents, model response or marking guide.
type Public struct {
	Version   int    `json:"version"`
	Kind      Kind   `json:"kind"`
	Prompt    string `json:"prompt"`
	Points100 int    `json:"points100"`
	Body      any    `json:"body"`
}
type Result struct {
	State    string `json:"state"` // scored or pending; a pending score is nil, never zero.
	Score100 *int   `json:"score100"`
}
type definition interface {
	public() any
	grade(json.RawMessage) (Result, error)
}
type Question struct {
	spec   Spec
	format definition
}

// Parse validates a complete immutable version. Version one has no negative
// marking; exam-level penalties and release policy belong to the exam module.
func Parse(s Spec) (Question, error) {
	if s.Version != 1 || !text(s.Prompt, 20000) || s.Points100 < 1 || s.Points100 > 100000 {
		return Question{}, Invalid
	}
	factory, ok := formats[s.Kind]
	if !ok {
		return Question{}, Invalid
	}
	d, err := factory(s)
	if err != nil {
		return Question{}, err
	}
	return Question{spec: Spec{Version: s.Version, Kind: s.Kind, Prompt: s.Prompt, Points100: s.Points100}, format: d}, nil
}
func (q Question) Public() Public {
	if q.format == nil {
		return Public{}
	}
	return Public{q.spec.Version, q.spec.Kind, q.spec.Prompt, q.spec.Points100, q.format.public()}
}
func (q Question) Grade(answer json.RawMessage) (Result, error) {
	if q.format == nil {
		return Result{}, Invalid
	}
	return q.format.grade(answer)
}
func Kinds() []Kind {
	return []Kind{SingleChoice, MultipleChoice, TrueFalse, TrueFalseSet, FillBlanks, ShortAnswer, Essay, File, Artwork, Matching}
}

type factory func(Spec) (definition, error)

var formats = map[Kind]factory{
	SingleChoice:   func(s Spec) (definition, error) { return parseChoice(s, false) },
	MultipleChoice: func(s Spec) (definition, error) { return parseChoice(s, true) },
	TrueFalse:      func(s Spec) (definition, error) { return parseTruth(s, false) },
	TrueFalseSet:   func(s Spec) (definition, error) { return parseTruth(s, true) },
	FillBlanks:     parseTextParts,
	ShortAnswer:    parseTextParts,
	Essay:          parseWritten,
	File:           parseWritten,
	Artwork:        parseWritten,
	Matching:       parseMatching,
}

// Reject foreign fields (including hidden candidate keys), null roots, trailing
// JSON and oversized answers instead of silently accepting a different format.
func decode(raw json.RawMessage, target any) error {
	if len(raw) == 0 || len(raw) > 1000000 || bytes.Equal(bytes.TrimSpace(raw), []byte("null")) {
		return Invalid
	}
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.DisallowUnknownFields()
	if err := dec.Decode(target); err != nil {
		return Invalid
	}
	if err := dec.Decode(new(any)); err != io.EOF {
		return Invalid
	}
	return nil
}
func text(s string, max int) bool { return strings.TrimSpace(s) != "" && len(s) <= max }
func scored(n int) Result         { return Result{State: "scored", Score100: &n} }
func pending() Result             { return Result{State: "pending"} }
func id(s string) bool {
	if len(s) < 1 || len(s) > 64 {
		return false
	}
	for _, c := range s {
		if !((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c == '_' || c == '-') {
			return false
		}
	}
	return true
}

type Option struct {
	ID   string `json:"id"`
	Text string `json:"text"`
}

func optionIDs(options []Option, min, max int) (map[string]bool, error) {
	if len(options) < min || len(options) > max {
		return nil, Invalid
	}
	out := map[string]bool{}
	for _, o := range options {
		if !id(o.ID) || !text(o.Text, 4000) || out[o.ID] {
			return nil, Invalid
		}
		out[o.ID] = true
	}
	return out, nil
}
func selected(values []string, allowed map[string]bool) bool {
	seen := map[string]bool{}
	for _, v := range values {
		if !allowed[v] || seen[v] {
			return false
		}
		seen[v] = true
	}
	return true
}
