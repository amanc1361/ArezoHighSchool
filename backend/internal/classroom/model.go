package classroom

import (
	"context"
	"errors"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"
)

var Invalid = errors.New("invalid learning request")
var Missing = errors.New("learning record missing")
var Conflict = errors.New("learning revision changed")

type RuleError struct{ Message string }

func (e RuleError) Error() string { return e.Message }

var uuid = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)

type Page[T any] struct {
	Items    []T `json:"items"`
	Total    int `json:"total"`
	Page     int `json:"page"`
	PageSize int `json:"pageSize"`
}
type Course struct {
	Active     bool     `json:"active"`
	ID         string   `json:"id"`
	Title      string   `json:"title"`
	ClassTitle string   `json:"classTitle"`
	YearTitle  string   `json:"yearTitle"`
	StartsOn   string   `json:"startsOn"`
	EndsOn     string   `json:"endsOn"`
	Timezone   string   `json:"timezone"`
	Today      string   `json:"today"`
	Modules    []string `json:"modules"`
	CanAssign  bool     `json:"canAssign"`
	CanGrade   bool     `json:"canGrade"`
	CanRelease bool     `json:"canRelease"`
	Staff      bool     `json:"staff"`
}
type ActivityInput struct {
	Title       string   `json:"title"`
	Body        string   `json:"body"`
	Kind        string   `json:"kind"`
	ModuleIndex int      `json:"moduleIndex"`
	OpensAt     string   `json:"opensAt"`
	DueAt       string   `json:"dueAt"`
	MaxScore    int      `json:"maxScore"`
	Weight      int      `json:"weight"`
	AllowLate   bool     `json:"allowLate"`
	SessionID   string   `json:"sessionId"`
	FileIDs     []string `json:"fileIds"`
}
type Activity struct {
	ActivityInput
	ID          string `json:"id"`
	OfferingID  string `json:"offeringId"`
	ModuleTitle string `json:"moduleTitle"`
	State       string `json:"state"`
	Revision    int    `json:"revision"`
	Students    int    `json:"students"`
	Submitted   int    `json:"submitted"`
	Graded      int    `json:"graded"`
	Released    int    `json:"released"`
	Timezone    string `json:"timezone"`
	CanSubmit   bool   `json:"canSubmit"`
}
type File struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	Size int    `json:"size"`
	Mime string `json:"mime"`
}
type Submission struct {
	Version     int    `json:"version"`
	Body        string `json:"body"`
	SubmittedAt string `json:"submittedAt"`
	Late        bool   `json:"late"`
	Files       []File `json:"files"`
}
type Review struct {
	Revision          int    `json:"revision"`
	SubmissionVersion int    `json:"submissionVersion"`
	Status            string `json:"status"`
	Score             int    `json:"score"`
	Feedback          string `json:"feedback"`
	CreatedAt         string `json:"createdAt"`
	ReleasedAt        string `json:"releasedAt"`
}
type Learner struct {
	AccountID         int64   `json:"accountId"`
	Name              string  `json:"name"`
	SubmissionVersion int     `json:"submissionVersion"`
	SubmittedAt       string  `json:"submittedAt"`
	Late              bool    `json:"late"`
	Review            *Review `json:"review"`
	PublishedReview   *Review `json:"publishedReview"`
}
type Event struct {
	ID        int64  `json:"id"`
	Actor     string `json:"actor"`
	Action    string `json:"action"`
	Reason    string `json:"reason"`
	CreatedAt string `json:"createdAt"`
}
type Detail struct {
	Course   Course        `json:"course"`
	Activity Activity      `json:"activity"`
	Files    []File        `json:"files"`
	Learners Page[Learner] `json:"learners"`
	Events   Page[Event]   `json:"events"`
}
type Work struct {
	Course      Course           `json:"course"`
	Activity    Activity         `json:"activity"`
	Learner     Learner          `json:"learner"`
	Submissions Page[Submission] `json:"submissions"`
	Reviews     Page[Review]     `json:"reviews"`
}
type BoardRow struct {
	AccountID     int64  `json:"accountId"`
	Name          string `json:"name"`
	Evaluated     int    `json:"evaluated"`
	Pending       int    `json:"pending"`
	Exempt        int    `json:"exempt"`
	WeightedScore *int   `json:"weightedScore"`
}
type Result struct {
	ID       string `json:"id"`
	Revision int    `json:"revision"`
}
type Command struct {
	RequestID        string        `json:"requestId"`
	ExpectedRevision int           `json:"expectedRevision"`
	Action           string        `json:"action"`
	Reason           string        `json:"reason"`
	Value            ActivityInput `json:"value"`
}
type SubmitCommand struct {
	RequestID       string   `json:"requestId"`
	ExpectedVersion int      `json:"expectedVersion"`
	Body            string   `json:"body"`
	FileIDs         []string `json:"fileIds"`
}
type ReviewCommand struct {
	RequestID         string `json:"requestId"`
	ExpectedRevision  int    `json:"expectedRevision"`
	SubmissionVersion int    `json:"submissionVersion"`
	Action            string `json:"action"`
	Status            string `json:"status"`
	Score             int    `json:"score"`
	Feedback          string `json:"feedback"`
	Reason            string `json:"reason"`
}

// ReviewMark pins both versions so a new submission or a concurrent review
// cannot be overwritten by a register opened earlier.
type ReviewMark struct {
	ActivityID        string `json:"activityId"`
	AccountID         int64  `json:"accountId"`
	ExpectedRevision  int    `json:"expectedRevision"`
	SubmissionVersion int    `json:"submissionVersion"`
	Status            string `json:"status"`
	Score             int    `json:"score"`
	Feedback          string `json:"feedback"`
}
type BatchReviewCommand struct {
	RequestID string       `json:"requestId"`
	Action    string       `json:"action"`
	Reason    string       `json:"reason"`
	Marks     []ReviewMark `json:"marks"`
}
type Repository interface {
	Courses(context.Context, []byte, string, string, int) (Page[Course], error)
	Course(context.Context, []byte, string, string) (Course, error)
	Activities(context.Context, []byte, string, string, string, string, int) (Page[Activity], error)
	Save(context.Context, []byte, string, string, string, Command) (Result, error)
	Detail(context.Context, []byte, string, string, string, int, int) (Detail, error)
	Submit(context.Context, []byte, string, string, SubmitCommand) (Result, error)
	Review(context.Context, []byte, string, string, int64, ReviewCommand) (Result, error)
	BatchReview(context.Context, []byte, string, string, BatchReviewCommand) (Result, error)
	Work(context.Context, []byte, string, string, int64, int, int) (Work, error)
	Board(context.Context, []byte, string, string, int, string, int) (Page[BoardRow], error)
	Sessions(context.Context, []byte, string, string, int) (Page[Lesson], error)
	Upload(context.Context, []byte, string, string, string, []byte) (File, error)
	Download(context.Context, []byte, string, string) (File, []byte, error)
}
type Lesson struct {
	ID          string `json:"id"`
	Date        string `json:"date"`
	StartMinute int    `json:"startMinute"`
	EndMinute   int    `json:"endMinute"`
	State       string `json:"state"`
	ChangeKind  string `json:"changeKind"`
	CanAttend   bool   `json:"canAttend"`
}
type Service struct{ Repository Repository }

func page(p int) int {
	if p < 1 {
		return 1
	}
	if p > 100000 {
		return 100000
	}
	return p
}
func text(s string, n int) bool { return utf8.RuneCountInString(s) <= n }
func (s Service) Courses(ctx context.Context, h []byte, c, q string, p int) (Page[Course], error) {
	if !text(q, 100) {
		return Page[Course]{}, Invalid
	}
	return s.Repository.Courses(ctx, h, c, strings.TrimSpace(q), page(p))
}
func (s Service) Course(ctx context.Context, h []byte, c, id string) (Course, error) {
	if !uuid.MatchString(id) {
		return Course{}, Invalid
	}
	return s.Repository.Course(ctx, h, c, id)
}
func (s Service) Activities(ctx context.Context, h []byte, c, id, q, state string, p int) (Page[Activity], error) {
	if !uuid.MatchString(id) || !text(q, 100) || (state != "" && state != "deleted") {
		return Page[Activity]{}, Invalid
	}
	return s.Repository.Activities(ctx, h, c, id, strings.TrimSpace(q), state, page(p))
}
func validFiles(ids []string) bool {
	if len(ids) > 5 {
		return false
	}
	seen := map[string]bool{}
	for _, id := range ids {
		if !uuid.MatchString(id) || seen[id] {
			return false
		}
		seen[id] = true
	}
	return true
}
func (s Service) Save(ctx context.Context, h []byte, c, off, id string, cmd Command) (Result, error) {
	cmd.Reason = strings.TrimSpace(cmd.Reason)
	cmd.Value.Title = strings.TrimSpace(cmd.Value.Title)
	cmd.Value.Body = strings.TrimSpace(cmd.Value.Body)
	if !uuid.MatchString(off) || (id != "" && !uuid.MatchString(id)) || !uuid.MatchString(cmd.RequestID) || cmd.ExpectedRevision < 0 || !text(cmd.Reason, 1000) {
		return Result{}, Invalid
	}
	if cmd.Action != "save" && cmd.Action != "publish" && cmd.Action != "cancel" && cmd.Action != "delete" && cmd.Action != "restore" && cmd.Action != "extend" {
		return Result{}, Invalid
	}
	if cmd.Action != "save" && (id == "" || cmd.Reason == "") {
		return Result{}, Invalid
	}
	if cmd.Action == "save" {
		v := cmd.Value
		_, a := time.Parse("2006-01-02T15:04", v.OpensAt)
		_, b := time.Parse("2006-01-02T15:04", v.DueAt)
		if v.Title == "" || !text(v.Title, 200) || !text(v.Body, 12000) || (v.Kind != "assignment" && v.Kind != "assessment") || v.ModuleIndex < 0 || v.ModuleIndex > 5 || a != nil || b != nil || v.MaxScore < 1 || v.MaxScore > 10000 || v.Weight < 1 || v.Weight > 1000 || (v.SessionID != "" && !uuid.MatchString(v.SessionID)) || !validFiles(v.FileIDs) {
			return Result{}, Invalid
		}
	}
	return s.Repository.Save(ctx, h, c, off, id, cmd)
}
func (s Service) Detail(ctx context.Context, h []byte, c, id, q string, p, ep int) (Detail, error) {
	if !uuid.MatchString(id) || !text(q, 100) {
		return Detail{}, Invalid
	}
	return s.Repository.Detail(ctx, h, c, id, strings.TrimSpace(q), page(p), page(ep))
}
func (s Service) Submit(ctx context.Context, h []byte, c, id string, v SubmitCommand) (Result, error) {
	v.Body = strings.TrimSpace(v.Body)
	if !uuid.MatchString(id) || !uuid.MatchString(v.RequestID) || v.ExpectedVersion < 0 || !text(v.Body, 12000) || !validFiles(v.FileIDs) || (v.Body == "" && len(v.FileIDs) == 0) {
		return Result{}, Invalid
	}
	return s.Repository.Submit(ctx, h, c, id, v)
}
func (s Service) Review(ctx context.Context, h []byte, c, id string, account int64, v ReviewCommand) (Result, error) {
	v.Reason = strings.TrimSpace(v.Reason)
	v.Feedback = strings.TrimSpace(v.Feedback)
	if !uuid.MatchString(id) || !uuid.MatchString(v.RequestID) || account < 1 || v.ExpectedRevision < 0 || v.SubmissionVersion < 0 || !text(v.Reason, 1000) || !text(v.Feedback, 4000) || (v.Action != "grade" && v.Action != "release") || (v.Action == "grade" && (v.Status != "scored" && v.Status != "exempt" || v.Score < 0 || v.Score > 10000 || v.Status == "exempt" && v.Score != 0)) || (v.Action == "release" && v.Reason == "") {
		return Result{}, Invalid
	}
	return s.Repository.Review(ctx, h, c, id, account, v)
}
func (s Service) BatchReview(ctx context.Context, h []byte, c, off string, v BatchReviewCommand) (Result, error) {
	v.Reason = strings.TrimSpace(v.Reason)
	if !uuid.MatchString(off) || !uuid.MatchString(v.RequestID) || len(v.Marks) == 0 || len(v.Marks) > 500 || !text(v.Reason, 1000) || (v.Action != "grade" && v.Action != "release") || (v.Action == "release" && v.Reason == "") {
		return Result{}, Invalid
	}
	seen := map[string]map[int64]bool{}
	for i := range v.Marks {
		m := &v.Marks[i]
		m.Feedback = strings.TrimSpace(m.Feedback)
		if !uuid.MatchString(m.ActivityID) || m.AccountID < 1 || m.ExpectedRevision < 0 || m.SubmissionVersion < 0 || !text(m.Feedback, 4000) || (v.Action == "grade" && ((m.Status != "scored" && m.Status != "exempt") || m.Score < 0 || m.Score > 10000 || (m.Status == "exempt" && m.Score != 0))) {
			return Result{}, Invalid
		}
		if seen[m.ActivityID] == nil {
			seen[m.ActivityID] = map[int64]bool{}
		}
		if seen[m.ActivityID][m.AccountID] {
			return Result{}, Invalid
		}
		seen[m.ActivityID][m.AccountID] = true
	}
	return s.Repository.BatchReview(ctx, h, c, off, v)
}
func (s Service) Work(ctx context.Context, h []byte, c, id string, a int64, p, rp int) (Work, error) {
	if !uuid.MatchString(id) || a < 0 {
		return Work{}, Invalid
	}
	return s.Repository.Work(ctx, h, c, id, a, page(p), page(rp))
}
func (s Service) Board(ctx context.Context, h []byte, c, id string, m int, q string, p int) (Page[BoardRow], error) {
	if !uuid.MatchString(id) || m < 0 || m > 5 || !text(q, 100) {
		return Page[BoardRow]{}, Invalid
	}
	return s.Repository.Board(ctx, h, c, id, m, strings.TrimSpace(q), page(p))
}
func (s Service) Sessions(ctx context.Context, h []byte, c, id string, p int) (Page[Lesson], error) {
	if !uuid.MatchString(id) {
		return Page[Lesson]{}, Invalid
	}
	return s.Repository.Sessions(ctx, h, c, id, page(p))
}
