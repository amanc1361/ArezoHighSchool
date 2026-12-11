// Package marking owns evaluations and immutable result releases, independently
// of the candidate's immutable submitted attempt and private question-bank keys.
package marking

import (
	"arezo/internal/exams"
	"arezo/internal/questions/questiontype"
	"encoding/json"
	"errors"
	"regexp"
	"time"
)

var Invalid = errors.New("invalid marking command")
var Missing = errors.New("marking sheet unavailable")
var Conflict = errors.New("marking revision changed")
var Expired = errors.New("regrade preview expired")
var Pending = errors.New("result is not complete or released")
var uuid = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)

type Mark struct {
	QuestionID string            `json:"questionId"`
	Prompt     string            `json:"prompt"`
	Kind       questiontype.Kind `json:"kind"`
	Points100  int               `json:"points100"`
	Score100   *int              `json:"score100"`
	Manual     bool              `json:"manual"`
	Feedback   string            `json:"feedback"`
	Criteria   map[string]int    `json:"criteria,omitempty"`
}
type ResultRow struct {
	QuestionID string `json:"questionId"`
	Prompt     string `json:"prompt"`
	Points100  int    `json:"points100"`
	Score100   *int   `json:"score100"`
	Feedback   string `json:"feedback"`
}
type Report struct {
	KeyVersion  int         `json:"keyVersion"`
	Title       string      `json:"title"`
	Version     int         `json:"version"`
	Revision    int         `json:"revision"`
	PublishedAt time.Time   `json:"publishedAt"`
	Rows        []ResultRow `json:"rows"`
	Score100    *int        `json:"score100"`
	Points100   int         `json:"points100"`
	Pending     int         `json:"pending"`
}
type File struct {
	ID         string `json:"id"`
	Name       string `json:"name"`
	Mime       string `json:"mime"`
	QuestionID string `json:"questionId"`
}
type Task struct {
	Question exams.Question          `json:"question"`
	Answer   json.RawMessage         `json:"answer"`
	Rubric   questiontype.WrittenKey `json:"rubric"`
}
type Sheet struct {
	KeyVersion         int             `json:"keyVersion"`
	PublicationHeld    bool            `json:"publicationHeld"`
	Reviews            []ReviewSummary `json:"reviews"`
	ReviewBlocked      bool            `json:"reviewBlocked"`
	PublicationBlocked bool            `json:"publicationBlocked"`
	ID                 string          `json:"id"`
	Revision           int             `json:"revision"`
	Title              string          `json:"title"`
	Marks              []Mark          `json:"marks"`
	Tasks              []Task          `json:"tasks"`
	Files              []File          `json:"files"`
	Preview            Report          `json:"preview"`
	CanGrade           bool            `json:"canGrade"`
	CanPublish         bool            `json:"canPublish"`
	PublishedVersion   int             `json:"publishedVersion"`
	PublishedRevision  int             `json:"publishedRevision"`
	ResultMode         string          `json:"resultMode"`
}
type Summary struct {
	ID               string `json:"id"`
	ExamID           string `json:"examId"`
	Title            string `json:"title"`
	Initialized      bool   `json:"initialized"`
	Pending          int    `json:"pending"`
	PublishedVersion int    `json:"publishedVersion"`
}
type Queue struct {
	Items    []Summary `json:"items"`
	Total    int       `json:"total"`
	Page     int       `json:"page"`
	PageSize int       `json:"pageSize"`
}
type Assessment struct {
	RequestID        string         `json:"requestId"`
	ExpectedRevision int            `json:"expectedRevision"`
	Scores           map[string]int `json:"scores"`
	Feedback         string         `json:"feedback"`
	Reason           string         `json:"reason"`
}
type Publication struct {
	RequestID        string `json:"requestId"`
	ExpectedRevision int    `json:"expectedRevision"`
	Reason           string `json:"reason"`
}
