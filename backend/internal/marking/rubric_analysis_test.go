package marking

import (
	"arezo/internal/exams"
	"arezo/internal/questions/questiontype"
	"encoding/json"
	"strings"
	"testing"
)

func TestRubricSnapshotHasOnlyValidatedHistoricalCriteria(t *testing.T) {
	q := exams.Question{Kind: questiontype.Essay, FormatVersion: 1, Prompt: "متن", Points100: 100, Body: json.RawMessage(`{"maxCharacters":100,"maxFiles":0}`)}
	raw := json.RawMessage(`{"modelResponse":"PRIVATE MODEL","criteria":[{"id":"b","title":"دوم","points100":60,"guide":"PRIVATE GUIDE"},{"id":"a","title":"اول","points100":40,"guide":"PRIVATE GUIDE"}]}`)
	score := 60
	m := Mark{Score100: &score, Criteria: map[string]int{"a": 0, "b": 60}}
	rows, hash := rubricSnapshot(q, raw, m)
	if len(rows) != 2 || rows[0].ID != "a" || rows[0].Score100 != 0 || rows[1].Score100 != 60 || len(hash) != 64 {
		t.Fatal(rows, hash)
	}
	b, _ := json.Marshal(rows)
	if strings.Contains(string(b), "PRIVATE") || strings.Contains(string(b), "guide") {
		t.Fatal("private guide captured")
	}
	reordered := json.RawMessage(`{"modelResponse":"OTHER","criteria":[{"id":"a","title":"اول","points100":40},{"id":"b","title":"دوم","points100":60}]}`)
	_, same := rubricSnapshot(q, reordered, m)
	if same != hash {
		t.Fatal("order or private guide altered analytical definition identity")
	}
	changed := json.RawMessage(strings.Replace(string(reordered), "اول", "ویرایش تازه", 1))
	_, different := rubricSnapshot(q, changed, m)
	if different == hash {
		t.Fatal("different criterion definitions merged")
	}
	m.Criteria = nil
	if rows, _ := rubricSnapshot(q, raw, m); len(rows) != 0 {
		t.Fatal("legacy total inferred into criteria")
	}
	m.Criteria = map[string]int{"a": 0, "b": 59}
	if rows, _ := rubricSnapshot(q, raw, m); len(rows) != 0 {
		t.Fatal("inconsistent criterion sum captured")
	}
}
