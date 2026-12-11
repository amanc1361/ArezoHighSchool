package exams

import (
	"arezo/internal/access"
	"arezo/internal/exams/assembly"
	"arezo/internal/questions"
	"arezo/internal/questions/questiontype"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"os"
	"reflect"
	"strings"
	"testing"
	"time"
)

func testCompleteBuilder(t *testing.T, db *sql.DB, s Service, bank questions.Service, designer, publisher, student []byte, center, course, group string) {
	t.Helper()
	ctx := context.Background()
	uid := func() string {
		var id string
		if e := db.QueryRow("SELECT gen_random_uuid()::text").Scan(&id); e != nil {
			t.Fatal(e)
		}
		return id
	}
	draft, e := s.Save(ctx, designer, center, "", Command{RequestID: uid(), Content: Content{Groups: []string{}, Users: []string{}, Questions: []Selection{}}})
	if e != nil || draft.CanPublish {
		t.Fatal("incomplete draft", draft, e)
	}
	if _, e = s.Publish(ctx, publisher, center, draft.ID, draft.Revision); !errors.Is(e, Invalid) {
		t.Fatal("incomplete published", e)
	}
	var fixtures []struct {
		Kind questiontype.Kind `json:"kind"`
		Body json.RawMessage   `json:"body"`
		Key  json.RawMessage   `json:"key"`
	}
	data, e := os.ReadFile("../questions/testdata/formats.json")
	if e != nil {
		t.Fatal(e)
	}
	if e = json.Unmarshal(data, &fixtures); e != nil {
		t.Fatal(e)
	}
	ref, e := bank.SaveReference(ctx, designer, center, "", questions.ReferenceCommand{RequestID: uid(), Value: questions.ReferenceData{Title: "اثر فرم کامل", Text: "مرجع دو سؤال نخست"}})
	if e != nil {
		t.Fatal(e)
	}
	selections := []Selection{}
	first := questions.Version{}
	for i, f := range fixtures {
		c := questions.Command{RequestID: uid(), Content: questions.Content{Kind: f.Kind, FormatVersion: 1, Body: f.Body, CourseID: course, Skill: "پذیرش فرم کامل", Difficulty: "medium", Prompt: "فرم کامل " + string(f.Kind), Points100: 100, Choices: []string{}}, StructuredKey: f.Key}
		if i < 2 {
			c.Content.Reference = &ref.SharedReference
		}
		v, e := bank.Save(ctx, designer, center, "", c)
		if e != nil {
			t.Fatal(e)
		}
		if i == 0 {
			first = v
		}
		selections = append(selections, Selection{v.ID, v.Version})
	}
	spec := assembly.Request{Mode: "mixed", KeepReferences: true, Fixed: []assembly.Selection{{ID: first.ID, Version: 1}}, Quotas: []assembly.Quota{{ID: "eight", Title: "هشت سؤال دیگر", Count: 8, Filter: assembly.Filter{Course: course, Skill: "پذیرش فرم کامل"}}}}
	result, e := s.Assemble(ctx, designer, center, spec)
	if e != nil || !result.Feasible || len(result.Questions) != 10 || result.FixedCount != 2 {
		t.Fatal("mixed assembly", result, e)
	}
	if _, e = s.Assemble(ctx, student, center, spec); !errors.Is(e, access.Denied) {
		t.Fatal("student assembly", e)
	}
	if _, e = s.Assemble(ctx, designer, "school", spec); !errors.Is(e, access.Denied) {
		t.Fatal("cross center assembly", e)
	}
	spec.Seed = result.Seed
	again, e := s.Assemble(ctx, designer, center, spec)
	if e != nil || !reflect.DeepEqual(result, again) {
		t.Fatal("seed changed", e)
	}
	loc, _ := time.LoadLocation("Asia/Tehran")
	clock := func(d time.Duration) string { return time.Now().Add(d).In(loc).Format("2006-01-02T15:04") }
	selected := []Selection{}
	ids := []string{}
	for _, q := range result.Questions {
		selected = append(selected, Selection{q.ID, q.Version})
		ids = append(ids, q.ID)
	}
	if _, e = db.Exec("UPDATE memberships SET grants=grants||ARRAY['exams.accommodate'] WHERE center=$1 AND account_id=(SELECT id FROM accounts WHERE username='exam-author-test')", center); e != nil {
		t.Fatal(e)
	}
	content := Content{Title: "فرم ده نوع کامل", OpensLocal: clock(time.Hour), ClosesLocal: clock(2 * time.Hour), Minutes: 30, Groups: []string{group}, Users: []string{}, Questions: selected, Sections: []Section{{ID: "first", Title: "بخش کامل", Questions: ids}}, SelectionPlan: &SelectionPlan{Request: spec}, Marking: &Scoring{Version: 1, Method: "penalty", Wrong100: -25, Blank100: 0}, Rules: &Rules{Attempts: 2, ShuffleQuestions: true, ShuffleOptions: true, Backtracking: false, ResultMode: "scheduled", ResultLocal: clock(4 * time.Hour), Exceptions: []Exception{{Username: "exam-student-test", OpensLocal: clock(time.Hour), ClosesLocal: clock(3 * time.Hour), Minutes: 90, Attempts: 3}}}}
	cmd := Command{RequestID: uid(), ExpectedRevision: draft.Revision, Content: content}
	saved, e := s.Save(ctx, designer, center, draft.ID, cmd)
	if e != nil || len(saved.Questions) != 10 || saved.Points100 != 1000 {
		t.Fatal("save complete", saved, e)
	}
	for _, q := range saved.Questions {
		if q.Kind == "" || len(q.Body) == 0 {
			t.Fatal("typed preview lost", q)
		}
	}
	raw, _ := json.Marshal(saved)
	for _, secret := range []string{"structuredKey", "answer_key", "modelResponse", "correct"} {
		if strings.Contains(string(raw), secret) {
			t.Fatal("private preview", secret)
		}
	}
	published, e := s.Publish(ctx, publisher, center, saved.ID, saved.Revision)
	if e != nil || published.PublishedAt == "" {
		t.Fatal("publish all types", e, published.Warnings)
	}
	var count int
	if e = db.QueryRow("SELECT count(*) FROM exam_questions WHERE center=$1 AND exam_id=$2 AND structured_key IS NOT NULL", center, published.ID).Scan(&count); e != nil || count != 10 {
		t.Fatal("private snapshot", count, e)
	}
	updated := questions.Command{RequestID: uid(), ExpectedVersion: 1, Content: first.Content, StructuredKey: first.StructuredKey}
	updated.Content.Prompt = "صورت جدید بانک"
	if _, e = bank.Save(ctx, designer, center, first.ID, updated); e != nil {
		t.Fatal(e)
	}
	historical, e := s.Read(ctx, publisher, center, published.ID)
	if e != nil || historical.Questions[0].Prompt != first.Content.Prompt {
		t.Fatal("published form rerolled", e)
	}
	copyID := uid()
	copy, e := s.Copy(ctx, designer, center, published.ID, copyID, published.Revision)
	if e != nil || copy.ID == published.ID || copy.PublishedAt != "" || copy.Content.OpensLocal != "" || len(copy.Questions) != 10 {
		t.Fatal("copy", copy, e)
	}
	repeat, e := s.Copy(ctx, designer, center, published.ID, copyID, published.Revision)
	if e != nil || copy.ID != repeat.ID {
		t.Fatal("copy duplicate", e)
	}
	if _, e = db.Exec("UPDATE memberships SET grants=array_remove(grants,'exams.accommodate') WHERE center=$1 AND account_id=(SELECT id FROM accounts WHERE username='exam-author-test')", center); e != nil {
		t.Fatal(e)
	}
	deniedContent := content
	deniedRules := *content.Rules
	deniedRules.Exceptions = append([]Exception(nil), content.Rules.Exceptions...)
	deniedRules.Exceptions[0].Minutes++
	deniedContent.Rules = &deniedRules
	if _, e = s.Save(ctx, designer, center, "", Command{RequestID: uid(), Content: deniedContent}); !errors.Is(e, access.Denied) {
		t.Fatal("accommodation permission ignored", e)
	}
	if _, e = db.Exec("UPDATE memberships SET grants=grants||ARRAY['exams.accommodate'] WHERE center=$1 AND account_id=(SELECT id FROM accounts WHERE username='exam-author-test')", center); e != nil {
		t.Fatal(e)
	}

	// Invalid result release and foreign exceptions remain reviewable drafts, never publishable.
	bad := content
	rules := *bad.Rules
	rules.ResultLocal = clock(time.Hour)
	bad.Rules = &rules
	blocked, e := s.Save(ctx, designer, center, "", Command{RequestID: uid(), Content: bad})
	if e != nil || blocked.CanPublish {
		t.Fatal("early results", e)
	}
	if _, e = s.Publish(ctx, publisher, center, blocked.ID, blocked.Revision); !errors.Is(e, Invalid) {
		t.Fatal("early results published", e)
	}
}
