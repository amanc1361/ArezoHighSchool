// Package questionword owns editable Word exchange and private staged imports.
package questionword

import (
	"arezo/internal/questions"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
)

var Invalid = errors.New("invalid Word document")
var Conflict = errors.New("Word batch changed")
var Missing = errors.New("Word batch unavailable or expired")

type Issue struct {
	Row     int    `json:"row"`
	Message string `json:"message"`
}
type Row struct {
	Number         int                      `json:"number"`
	Command        questions.Command        `json:"command"`
	Image          []byte                   `json:"image,omitempty"`
	Reference      *questions.ReferenceData `json:"reference,omitempty"`
	ReferenceImage []byte                   `json:"referenceImage,omitempty"`
	Issues         []string                 `json:"issues"`
}
type Payload struct {
	Rows         []Row   `json:"rows"`
	Warnings     []Issue `json:"warnings"`
	Acknowledged bool    `json:"acknowledged"`
}
type Batch struct {
	ID          string   `json:"id"`
	Revision    int      `json:"revision"`
	State       string   `json:"state"`
	Source      string   `json:"source"`
	Payload     Payload  `json:"payload"`
	QuestionIDs []string `json:"questionIds"`
}
type Edit struct {
	ExpectedRevision int                 `json:"expectedRevision"`
	Rows             []questions.Command `json:"rows"`
	Acknowledged     bool                `json:"acknowledged"`
}
type Converter interface {
	Convert(context.Context, []byte) ([]byte, error)
}
type Store struct {
	DB        *sql.DB
	Converter Converter
}
type Selection struct {
	ID      string `json:"id"`
	Version int    `json:"version"`
}
type ExportRequest struct {
	Mode      string      `json:"mode"`
	Questions []Selection `json:"questions"`
}

func jsonBytes(v any) []byte { b, _ := json.Marshal(v); return b }
