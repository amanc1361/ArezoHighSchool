package marking

import (
	"arezo/internal/exams"
	"arezo/internal/questions/questiontype"
	"encoding/json"
	"fmt"
	"strings"
)

func manual(k questiontype.Kind) bool {
	return k == questiontype.Essay || k == questiontype.File || k == questiontype.Artwork
}
func blank(k questiontype.Kind) json.RawMessage {
	switch k {
	case questiontype.SingleChoice, questiontype.MultipleChoice:
		return json.RawMessage(`{"selected":[]}`)
	case questiontype.TrueFalse, questiontype.TrueFalseSet, questiontype.ShortAnswer, questiontype.FillBlanks:
		return json.RawMessage(`{"values":{}}`)
	case questiontype.Matching:
		return json.RawMessage(`{"pairs":{}}`)
	default:
		return json.RawMessage(`{"text":"","fileIds":[]}`)
	}
}
func answered(k questiontype.Kind, raw json.RawMessage) bool {
	switch k {
	case questiontype.SingleChoice, questiontype.MultipleChoice:
		var a questiontype.ChoiceAnswer
		json.Unmarshal(raw, &a)
		return len(a.Selected) > 0
	case questiontype.TrueFalse, questiontype.TrueFalseSet:
		var a questiontype.TruthAnswer
		json.Unmarshal(raw, &a)
		return len(a.Values) > 0
	case questiontype.ShortAnswer, questiontype.FillBlanks:
		var a questiontype.TextAnswer
		json.Unmarshal(raw, &a)
		for _, v := range a.Values {
			if strings.TrimSpace(v) != "" {
				return true
			}
		}
		return false
	case questiontype.Matching:
		var a questiontype.MatchAnswer
		json.Unmarshal(raw, &a)
		return len(a.Pairs) > 0
	default:
		var a questiontype.WrittenAnswer
		json.Unmarshal(raw, &a)
		return strings.TrimSpace(a.Text) != "" || len(a.FileIDs) > 0
	}
}
func spec(q exams.Question, key json.RawMessage, legacy *int) questiontype.Spec {
	if len(key) == 0 && legacy != nil {
		key, _ = json.Marshal(questiontype.ChoiceKey{Correct: []string{fmt.Sprint("legacy-", *legacy)}})
	}
	return questiontype.Spec{Version: q.FormatVersion, Kind: q.Kind, Prompt: q.Prompt, Points100: q.Points100, Body: q.Body, Key: key}
}
func initial(q exams.Question, key json.RawMessage, legacy *int, answer json.RawMessage, policy exams.Scoring) (Mark, error) {
	m := Mark{QuestionID: q.ID, Prompt: q.Prompt, Kind: q.Kind, Points100: q.Points100, Manual: manual(q.Kind)}
	p, e := questiontype.Parse(spec(q, key, legacy))
	if e != nil {
		return m, e
	}
	if len(answer) == 0 {
		answer = blank(q.Kind)
	}
	r, e := p.Grade(answer)
	if e != nil {
		return m, e
	}
	if !m.Manual {
		r = exams.ApplyMarking(policy, r, answered(q.Kind, answer))
	}
	m.Score100 = r.Score100
	return m, nil
}
func report(title string, revision int, marks []Mark, keyVersion int) Report {
	out := Report{Title: title, Revision: revision, Rows: []ResultRow{}, KeyVersion: keyVersion}
	total := 0
	for _, m := range marks {
		out.Rows = append(out.Rows, ResultRow{QuestionID: m.QuestionID, Prompt: m.Prompt, Points100: m.Points100, Score100: m.Score100, Feedback: m.Feedback})
		out.Points100 += m.Points100
		if m.Score100 == nil {
			out.Pending++
		} else {
			total += *m.Score100
		}
	}
	if out.Pending == 0 {
		out.Score100 = &total
	}
	return out
}
