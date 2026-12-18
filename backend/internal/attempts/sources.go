package attempts

import (
	"context"
	"database/sql"
)

type QuestionSource struct {
	QuestionID      string `json:"questionId"`
	Source          string `json:"source"`
	ReferenceTitle  string `json:"referenceTitle"`
	ReferenceSource string `json:"referenceSource"`
}

// Metadata comes from the frozen exam version, only after an authorized attempt
// has a receipt. It is not included in the active question projection.
func attachSources(ctx context.Context, tx *sql.Tx, c string, v *View) error {
	v.Sources = []QuestionSource{}
	if v.Receipt == nil {
		return nil
	}
	rows, e := tx.QueryContext(ctx, `SELECT question_id::text,question_version,COALESCE(content->>'source',''),COALESCE(content->'reference'->>'title',''),COALESCE(content->'reference'->>'source','') FROM exam_questions WHERE center=$1 AND exam_id=$2`, c, v.ExamID)
	if e != nil {
		return e
	}
	defer rows.Close()
	type versioned struct {
		source  QuestionSource
		version int
	}
	found := map[string]versioned{}
	for rows.Next() {
		var s QuestionSource
		var version int
		if e = rows.Scan(&s.QuestionID, &version, &s.Source, &s.ReferenceTitle, &s.ReferenceSource); e != nil {
			return e
		}
		found[s.QuestionID] = versioned{s, version}
	}
	if e = rows.Err(); e != nil {
		return e
	}
	for _, q := range v.Questions {
		if item, ok := found[q.ID]; ok && item.version == q.Version && (item.source.Source != "" || item.source.ReferenceSource != "") {
			v.Sources = append(v.Sources, item.source)
		}
	}
	return nil
}
