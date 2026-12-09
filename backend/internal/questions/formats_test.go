package questions

import (
	"arezo/internal/access"
	"arezo/internal/questions/questiontype"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"os"
	"reflect"
	"strings"
	"sync"
	"testing"
)

type formatFixture struct {
	Kind questiontype.Kind `json:"kind"`
	Body json.RawMessage   `json:"body"`
	Key  json.RawMessage   `json:"key"`
}

func testStructuredFormats(t *testing.T, db *sql.DB, s Service, author, viewer, foreign []byte, course, existing string) {
	t.Helper()
	ctx := context.Background()
	var fixtures []formatFixture
	raw, e := os.ReadFile("testdata/formats.json")
	if e != nil {
		t.Fatal(e)
	}
	if e = json.Unmarshal(raw, &fixtures); e != nil {
		t.Fatal(e)
	}
	uid := func() string {
		t.Helper()
		var id string
		if e := db.QueryRow("SELECT gen_random_uuid()::text").Scan(&id); e != nil {
			t.Fatal(e)
		}
		return id
	}
	run := uid()
	for _, f := range fixtures {
		t.Run(string(f.Kind), func(t *testing.T) {
			c := Command{RequestID: uid(), Content: Content{Kind: f.Kind, FormatVersion: 1, Body: f.Body, CourseID: course, Prompt: "ساختاریافته " + string(f.Kind) + " " + run, Skill: "تحلیل", Difficulty: "medium", Points100: 100, Choices: []string{}}, StructuredKey: f.Key}
			results := make([]Version, 2)
			errs := make([]error, 2)
			var wg sync.WaitGroup
			for i := range results {
				wg.Add(1)
				go func(i int) { defer wg.Done(); results[i], errs[i] = s.Save(ctx, author, "school", "", c) }(i)
			}
			wg.Wait()
			for _, err := range errs {
				if err != nil {
					t.Fatal(err)
				}
			}
			saved := results[0]
			if saved.ID != results[1].ID || saved.Version != 1 {
				t.Fatal("duplicate creation", results)
			}
			if !reflect.DeepEqual(jsonValue(t, saved.StructuredKey), jsonValue(t, f.Key)) {
				t.Fatal("structured key did not round-trip", saved)
			}
			if f.Kind == questiontype.SingleChoice {
				if saved.Key == nil || *saved.Key != 1 || len(saved.Content.Choices) != 2 || !saved.Content.FixedOptions {
					t.Fatal("legacy exam projection", saved)
				}
			} else if saved.Key != nil || len(saved.Content.Choices) != 0 {
				t.Fatal("non-choice got legacy key", saved)
			}
			readOnly, err := s.Read(ctx, viewer, "school", saved.ID, 0)
			if err != nil {
				t.Fatal(err)
			}
			public, _ := json.Marshal(readOnly)
			for _, secret := range []string{"structuredKey", `"key"`, `"correct"`, `"accepted"`, `"criteria"`, `"modelResponse"`, `"pairs"`, "PRIVATE"} {
				if strings.Contains(string(public), secret) {
					t.Fatal("key leaked to bank viewer", string(public))
				}
			}
			if _, err = s.Save(ctx, viewer, "school", "", c); !errors.Is(err, access.Denied) {
				t.Fatal("viewer authored", err)
			}
			if _, err = s.Read(ctx, foreign, "school", saved.ID, 0); !errors.Is(err, access.Denied) {
				t.Fatal("foreign center", err)
			}
			filtered, err := s.List(ctx, viewer, "school", Query{Search: c.Content.Prompt, Kind: f.Kind, Page: 1})
			if err != nil || filtered.Total != 1 || filtered.Items[0].Kind != f.Kind {
				t.Fatal("format search/filter", filtered, err)
			}
			exam, err := s.List(ctx, author, "school", Query{Search: c.Content.Prompt, ExamCompatible: true, Page: 1})
			want := 0
			if f.Kind == questiontype.SingleChoice {
				want = 1
			}
			if err != nil || exam.Total != want {
				t.Fatal("exam picker guard", exam, err)
			}
			// New payload with the same request ID must not replace the first version.
			changed := c
			changed.Content.Prompt += " تغییر"
			if _, err = s.Save(ctx, author, "school", "", changed); !errors.Is(err, Conflict) {
				t.Fatal("changed retry", err)
			}
			c.ExpectedVersion = 1
			c.RequestID = uid()
			c.Content.Prompt += " نسخه دوم"
			updated, err := s.Save(ctx, author, "school", saved.ID, c)
			if err != nil || updated.Version != 2 {
				t.Fatal(updated, err)
			}
			previous, err := s.Read(ctx, author, "school", saved.ID, 1)
			if err != nil || previous.Content.Prompt != saved.Content.Prompt || !reflect.DeepEqual(jsonValue(t, previous.StructuredKey), jsonValue(t, f.Key)) {
				t.Fatal("old format version overwritten", previous, err)
			}
			c.RequestID = uid()
			if _, err = s.Save(ctx, author, "school", saved.ID, c); !errors.Is(err, Conflict) {
				t.Fatal("stale structured write", err)
			}
			invalid := c
			invalid.ExpectedVersion = 0
			invalid.RequestID = uid()
			invalid.StructuredKey = nil
			if _, err = s.Save(ctx, author, "school", "", invalid); !errors.Is(err, Invalid) {
				t.Fatal("missing private key", err)
			}
		})
	}
	// Changing an existing legacy question appends a version; old snapshots survive.
	legacy, e := s.Read(ctx, author, "school", existing, 2)
	if e != nil {
		t.Fatal(e)
	}
	f := fixtures[1]
	c := Command{RequestID: uid(), ExpectedVersion: 2, Content: legacy.Content, StructuredKey: f.Key}
	c.Content.Kind = f.Kind
	c.Content.FormatVersion = 1
	c.Content.Body = f.Body
	c.Content.Points100 = 100
	changed, e := s.Save(ctx, author, "school", existing, c)
	if e != nil || changed.Version != 3 || changed.Content.Kind != f.Kind {
		t.Fatal("legacy upgrade", changed, e)
	}
	old, e := s.Read(ctx, author, "school", existing, 2)
	if e != nil || old.Content.Kind != "" || old.Key == nil || len(old.StructuredKey) != 0 {
		t.Fatal("legacy historical format changed", old, e)
	}
}
func jsonValue(t *testing.T, raw json.RawMessage) any {
	t.Helper()
	var v any
	if e := json.Unmarshal(raw, &v); e != nil {
		t.Fatal(e)
	}
	return v
}
