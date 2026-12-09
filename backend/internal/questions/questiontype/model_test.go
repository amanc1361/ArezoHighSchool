package questiontype

import (
	"encoding/json"
	"errors"
	"strings"
	"testing"
)

func raw(s string) json.RawMessage { return json.RawMessage(s) }
func spec(kind Kind, body, key string) Spec {
	return Spec{Version: 1, Kind: kind, Prompt: "صورت سؤال", Points100: 200, Body: raw(body), Key: raw(key)}
}

var choices = `{"options":[{"id":"a","text":"الف"},{"id":"b","text":"ب"},{"id":"c","text":"ج"}],"fixedOrder":true}`

func TestFormats(t *testing.T) {
	cases := []struct {
		spec   Spec
		answer string
		points int
		state  string
	}{
		{spec(SingleChoice, choices, `{"correct":["a"]}`), `{"selected":["a"]}`, 200, "scored"},
		{spec(MultipleChoice, choices, `{"correct":["a","c"]}`), `{"selected":["c","a"]}`, 200, "scored"},
		{spec(TrueFalse, `{"parts":[{"id":"p","text":"گزاره","points100":200}]}`, `{"correct":{"p":false}}`), `{"values":{"p":false}}`, 200, "scored"},
		{spec(TrueFalseSet, `{"parts":[{"id":"a","text":"اول","points100":50},{"id":"b","text":"دوم","points100":150}]}`, `{"correct":{"a":true,"b":false}}`), `{"values":{"a":true,"b":true}}`, 50, "scored"},
		{spec(FillBlanks, `{"parts":[{"id":"a","label":"اول","points100":50},{"id":"b","label":"دوم","points100":150}]}`, `{"accepted":{"a":["کی"],"b":["12","twelve"]}}`), `{"values":{"a":"كي","b":" ۱۲ "}}`, 200, "scored"},
		{spec(ShortAnswer, `{"parts":[{"id":"a","label":"پاسخ","points100":200}]}`, `{"accepted":{"a":["Hello World"]}}`), `{"values":{"a":" hello   WORLD "}}`, 200, "scored"},
		{spec(Essay, `{"maxCharacters":100,"maxFiles":0}`, `{"modelResponse":"PRIVATE MODEL","criteria":[{"id":"a","title":"روش","points100":200,"guide":"PRIVATE GUIDE"}]}`), `{"text":"پاسخ تشریحی","fileIds":[]}`, 0, "pending"},
		{spec(File, `{"maxCharacters":0,"maxFiles":2}`, `{"criteria":[{"id":"a","title":"روش","points100":200}]}`), `{"text":"","fileIds":["00000000-0000-0000-0000-000000000001"]}`, 0, "pending"},
		{spec(Artwork, `{"maxCharacters":200,"maxFiles":5}`, `{"criteria":[{"id":"a","title":"روش","points100":200}]}`), `{"text":"شرح اثر","fileIds":["00000000-0000-0000-0000-000000000001"]}`, 0, "pending"},
		{spec(Matching, `{"left":[{"id":"a","text":"اول","points100":50},{"id":"b","text":"دوم","points100":150}],"right":[{"id":"x","text":"یک"},{"id":"y","text":"دو"}]}`, `{"pairs":{"a":"x","b":"y"}}`), `{"pairs":{"a":"x"}}`, 50, "scored"},
	}
	if len(cases) != len(Kinds()) {
		t.Fatal("format missing from acceptance")
	}
	for _, c := range cases {
		t.Run(string(c.spec.Kind), func(t *testing.T) {
			q, err := Parse(c.spec)
			if err != nil {
				t.Fatal(err)
			}
			result, err := q.Grade(raw(c.answer))
			if err != nil || result.State != c.state {
				t.Fatal(result, err)
			}
			if c.state == "pending" {
				if result.Score100 != nil {
					t.Fatal("pending became zero")
				}
			} else if result.Score100 == nil || *result.Score100 != c.points {
				t.Fatal(result)
			}
			public, err := json.Marshal(q.Public())
			if err != nil {
				t.Fatal(err)
			}
			for _, hidden := range []string{`"key"`, `"correct"`, `"accepted"`, `"criteria"`, `"modelResponse"`, `"guide"`, "PRIVATE"} {
				if strings.Contains(string(public), hidden) {
					t.Fatal("private data in candidate DTO", string(public))
				}
			}
			if _, err = q.Grade(raw(`{"unknown":true}`)); !errors.Is(err, Invalid) {
				t.Fatal("foreign answer accepted", err)
			}
		})
	}
}
func TestObjectiveBlanksAndInvalidAnswers(t *testing.T) {
	q, err := Parse(spec(SingleChoice, choices, `{"correct":["a"]}`))
	if err != nil {
		t.Fatal(err)
	}
	for _, answer := range []string{`{"selected":[]}`, `{"selected":["b"]}`} {
		r, e := q.Grade(raw(answer))
		if e != nil || r.Score100 == nil || *r.Score100 != 0 {
			t.Fatal(r, e)
		}
	}
	for _, answer := range []string{`null`, `{"selected":["a","b"]}`, `{"selected":["z"]}`, `{"selected":["a"],"key":"a"}`, `{"selected":["a"]} {}`} {
		if _, e := q.Grade(raw(answer)); !errors.Is(e, Invalid) {
			t.Fatal(answer, e)
		}
	}
	m, _ := Parse(spec(MultipleChoice, choices, `{"correct":["a","c"]}`))
	r, e := m.Grade(raw(`{"selected":["a"]}`))
	if e != nil || *r.Score100 != 0 {
		t.Fatal("partial multi-selection earned credit", r, e)
	}
	if _, e = m.Grade(raw(`{"selected":["a","a"]}`)); !errors.Is(e, Invalid) {
		t.Fatal("duplicate option", e)
	}
	truth, _ := Parse(spec(TrueFalse, `{"parts":[{"id":"a","text":"گزاره","points100":200}]}`, `{"correct":{"a":false}}`))
	if _, e := truth.Grade(raw(`{"values":{"a":null}}`)); !errors.Is(e, Invalid) {
		t.Fatal("null interpreted as false", e)
	}
	r, e = truth.Grade(raw(`{"values":{}}`))
	if e != nil || *r.Score100 != 0 {
		t.Fatal("blank interpreted as false", r, e)
	}
}
func TestDefinitionValidationAndIsolation(t *testing.T) {
	base := spec(SingleChoice, choices, `{"correct":["a"]}`)
	for _, edit := range []func(*Spec){
		func(s *Spec) { s.Version = 2 }, func(s *Spec) { s.Kind = "unknown" }, func(s *Spec) { s.Points100 = 0 },
		func(s *Spec) { s.Key = raw(`{"correct":["unknown"]}`) }, func(s *Spec) { s.Key = raw(`{"correct":["a","a"]}`) },
		func(s *Spec) { s.Body = raw(`{"options":[{"id":"a","text":"اول"},{"id":"a","text":"دوم"}]}`) },
	} {
		s := base
		edit(&s)
		if _, err := Parse(s); !errors.Is(err, Invalid) {
			t.Fatal("invalid definition", s, err)
		}
	}
	q, err := Parse(base)
	if err != nil {
		t.Fatal(err)
	}
	public := q.Public().Body.(ChoiceBody)
	public.Options[0].ID = "corrupted"
	r, err := q.Grade(raw(`{"selected":["a"]}`))
	if err != nil || *r.Score100 != 200 || q.Public().Body.(ChoiceBody).Options[0].ID != "a" {
		t.Fatal("public copy mutated immutable question", r, err)
	}
	bad := spec(TrueFalseSet, `{"parts":[{"id":"a","text":"گزاره","points100":100}]}`, `{"correct":{"a":true}}`)
	if _, err = Parse(bad); !errors.Is(err, Invalid) {
		t.Fatal("part points did not match total", err)
	}
}
func TestManualRubricAndUnicodeLimit(t *testing.T) {
	s := spec(Essay, `{"maxCharacters":3,"maxFiles":0}`, `{"criteria":[{"id":"a","title":"روش","points100":50},{"id":"b","title":"نتیجه","points100":150}]}`)
	q, err := Parse(s)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = q.Grade(raw(`{"text":"آبی","fileIds":[]}`)); err != nil {
		t.Fatal("Persian counted as bytes", err)
	}
	for _, answer := range []string{`{"text":"چهار","fileIds":[]}`, `{"text":"","fileIds":["bad"]}`} {
		if _, err = q.Grade(raw(answer)); !errors.Is(err, Invalid) {
			t.Fatal(answer, err)
		}
	}
	for _, scores := range []map[string]int{{"a": 0}, {"a": 51, "b": 0}, {"a": 0, "b": -1}, {"a": 0, "foreign": 0}} {
		if _, err = q.Assess(scores); !errors.Is(err, Invalid) {
			t.Fatal(scores, err)
		}
	}
	r, err := q.Assess(map[string]int{"a": 0, "b": 0})
	if err != nil || r.Score100 == nil || *r.Score100 != 0 || r.State != "scored" {
		t.Fatal("explicit zero assessment", r, err)
	}
	r, err = q.Assess(map[string]int{"a": 50, "b": 100})
	if err != nil || *r.Score100 != 150 {
		t.Fatal(r, err)
	}
}
