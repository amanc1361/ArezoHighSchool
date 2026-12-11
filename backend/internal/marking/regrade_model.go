package marking

import (
	"arezo/internal/exams"
	"encoding/json"
	"time"
)

const RegradeLimit = 1000

type KeyChange struct {
	QuestionID string          `json:"questionId"`
	Key        json.RawMessage `json:"key"`
}
type KeyQuestion struct {
	Question exams.Question  `json:"question"`
	Key      json.RawMessage `json:"key"`
}
type RegradeExam struct {
	ExamID      string        `json:"examId"`
	Title       string        `json:"title"`
	KeyVersion  int           `json:"keyVersion"`
	Questions   []KeyQuestion `json:"questions"`
	Submitted   int           `json:"submitted"`
	Unsubmitted int           `json:"unsubmitted"`
	Limit       int           `json:"limit"`
}
type RegradeRequest struct {
	RequestID          string      `json:"requestId"`
	ExpectedKeyVersion int         `json:"expectedKeyVersion"`
	Reason             string      `json:"reason"`
	Changes            []KeyChange `json:"changes"`
}
type RegradeRow struct {
	SheetID          string `json:"sheetId"`
	Revision         int    `json:"revision"`
	KeyVersion       int    `json:"keyVersion"`
	Before100        *int   `json:"before100"`
	After100         *int   `json:"after100"`
	Delta100         *int   `json:"delta100"`
	Pending          int    `json:"pending"`
	ChangedQuestions int    `json:"changedQuestions"`
	PublishedVersion int    `json:"publishedVersion"`
	Blocked          bool   `json:"blocked"`
}
type RegradeBatch struct {
	ID            string       `json:"id"`
	ExamID        string       `json:"examId"`
	Title         string       `json:"title"`
	BaseVersion   int          `json:"baseVersion"`
	TargetVersion *int         `json:"targetVersion"`
	Reason        string       `json:"reason"`
	Changes       []KeyChange  `json:"changes"`
	Rows          []RegradeRow `json:"rows"`
	Total         int          `json:"total"`
	Changed       int          `json:"changed"`
	Blocked       int          `json:"blocked"`
	Unsubmitted   int          `json:"unsubmitted"`
	CreatedAt     time.Time    `json:"createdAt"`
	ExpiresAt     time.Time    `json:"expiresAt"`
	AppliedAt     *time.Time   `json:"appliedAt"`
	CanApply      bool         `json:"canApply"`
}
type RegradeCatalogItem struct {
	ExamID     string `json:"examId"`
	Title      string `json:"title"`
	KeyVersion int    `json:"keyVersion"`
	Submitted  int    `json:"submitted"`
}
type RegradeCatalog struct {
	Items    []RegradeCatalogItem `json:"items"`
	Total    int                  `json:"total"`
	Page     int                  `json:"page"`
	PageSize int                  `json:"pageSize"`
}
type regradeSource struct {
	r             record
	exam          string
	row           RegradeRow
	before, after []Mark
}
