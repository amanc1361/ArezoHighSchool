// Package attempts owns candidate attempts, private files and immutable receipts.
package attempts

import (
	"arezo/internal/exams"
	"encoding/json"
	"errors"
	"regexp"
	"time"
)

var Invalid = errors.New("invalid candidate command")
var Missing = errors.New("attempt unavailable")
var Conflict = errors.New("attempt revision changed")
var Closed = errors.New("attempt window closed")
var uuid = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)

type File struct {
	ID         string `json:"id"`
	QuestionID string `json:"questionId"`
	Name       string `json:"name"`
	Mime       string `json:"mime"`
	Size       int    `json:"size"`
}
type Receipt struct {
	ID          string    `json:"id"`
	SubmittedAt time.Time `json:"submittedAt"`
	Reason      string    `json:"reason"`
	Digest      string    `json:"digest"`
}
type View struct {
	Sources      []QuestionSource           `json:"sources"`
	ID           string                     `json:"id"`
	ExamID       string                     `json:"examId"`
	Title        string                     `json:"title"`
	Instructions string                     `json:"instructions"`
	Number       int                        `json:"number"`
	Revision     int                        `json:"revision"`
	Position     int                        `json:"position"`
	StartedAt    time.Time                  `json:"startedAt"`
	DueAt        time.Time                  `json:"dueAt"`
	ServerNow    time.Time                  `json:"serverNow"`
	Backtracking bool                       `json:"backtracking"`
	Questions    []exams.Question           `json:"questions"`
	Sections     []exams.Section            `json:"sections"`
	Answers      map[string]json.RawMessage `json:"answers"`
	Files        []File                     `json:"files"`
	Receipt      *Receipt                   `json:"receipt"`
}
type Summary struct {
	ID        string `json:"id"`
	Number    int    `json:"number"`
	Submitted bool   `json:"submitted"`
}
type Lobby struct {
	ResultSelection string    `json:"resultSelection"`
	ExamID          string    `json:"examId"`
	Title           string    `json:"title"`
	Instructions    string    `json:"instructions"`
	OpensAt         time.Time `json:"opensAt"`
	ClosesAt        time.Time `json:"closesAt"`
	ServerNow       time.Time `json:"serverNow"`
	Minutes         int       `json:"minutes"`
	MaxAttempts     int       `json:"maxAttempts"`
	CanStart        bool      `json:"canStart"`
	Attempts        []Summary `json:"attempts"`
}
type Command struct {
	RequestID        string          `json:"requestId"`
	ExpectedRevision int             `json:"expectedRevision"`
	QuestionID       string          `json:"questionId"`
	Answer           json.RawMessage `json:"answer"`
	NextPosition     *int            `json:"nextPosition"`
}
