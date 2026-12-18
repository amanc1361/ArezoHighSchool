package attendance

import (
	"context"
	"errors"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"
)

var Invalid = errors.New("invalid attendance request")
var Missing = errors.New("session missing")
var Conflict = errors.New("attendance revision changed")

type RuleError struct{ Message string }

func (e RuleError) Error() string { return e.Message }

var uuid = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)

type Query struct {
	StartsOn string
	EndsOn   string
	Search   string
	Page     int
}
type Instructor struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}
type DeliveryCount struct {
	Channel string `json:"channel"`
	State   string `json:"state"`
	Count   int    `json:"count"`
}
type Notice struct {
	Kind     string          `json:"kind"`
	Captured bool            `json:"captured"`
	Expanded bool            `json:"expanded"`
	Channels []string        `json:"channels"`
	Counts   []DeliveryCount `json:"counts"`
}
type Session struct {
	assignedForWrite bool
	LeadID           string `json:"leadId"`
	LeadName         string `json:"leadName"`
	CanAssign        bool   `json:"canAssign"`

	Timezone      string   `json:"timezone"`
	ID            string   `json:"id"`
	Date          string   `json:"date"`
	StartMinute   int      `json:"startMinute"`
	EndMinute     int      `json:"endMinute"`
	Title         string   `json:"title"`
	ClassTitle    string   `json:"classTitle"`
	Teachers      []string `json:"teachers"`
	State         string   `json:"state"`
	Revision      int      `json:"revision"`
	RegisterState string   `json:"registerState"`
	Outcome       string   `json:"outcome"`
	Students      int      `json:"students"`
	Marked        int      `json:"marked"`
	CanRecord     bool     `json:"canRecord"`
	CanFinalize   bool     `json:"canFinalize"`
	CanReopen     bool     `json:"canReopen"`
}
type Mark struct {
	AccountID   int64  `json:"accountId"`
	Status      string `json:"status"`
	LateMinutes int    `json:"lateMinutes"`
	Note        string `json:"note"`
}
type Student struct {
	Mark
	Name string `json:"name"`
}
type Change struct {
	Name   string `json:"name"`
	Before Mark   `json:"before"`
	After  Mark   `json:"after"`
}
type Event struct {
	Changes   []Change `json:"changes"`
	ID        int64    `json:"id"`
	Actor     string   `json:"actor"`
	Action    string   `json:"action"`
	Reason    string   `json:"reason"`
	Revision  int      `json:"revision"`
	CreatedAt string   `json:"createdAt"`
}
type Page[T any] struct {
	Items    []T `json:"items"`
	Total    int `json:"total"`
	Page     int `json:"page"`
	PageSize int `json:"pageSize"`
}
type Detail struct {
	Instructors []Instructor `json:"instructors"`
	Notice      *Notice      `json:"notice"`

	Session  Session       `json:"session"`
	Students Page[Student] `json:"students"`
	Events   Page[Event]   `json:"events"`
}
type Command struct {
	LeadID           string `json:"leadId,omitempty"`
	RequestID        string `json:"requestId"`
	ExpectedRevision int    `json:"expectedRevision"`
	Action           string `json:"action"`
	Outcome          string `json:"outcome"`
	Reason           string `json:"reason"`
	Marks            []Mark `json:"marks"`
}
type Context struct {
	Today    string `json:"today"`
	Timezone string `json:"timezone"`
}
type Repository interface {
	Context(context.Context, []byte, string) (Context, error)
	Daily(context.Context, []byte, string, DailyQuery) (DailyReport, error)
	List(context.Context, []byte, string, Query) (Page[Session], error)
	Detail(context.Context, []byte, string, string, string, int, int) (Detail, error)
	Apply(context.Context, []byte, string, string, Command) (int, error)
}
type Service struct{ Repository Repository }

func (s Service) Context(ctx context.Context, h []byte, c string) (Context, error) {
	return s.Repository.Context(ctx, h, c)
}
func (s Service) Daily(ctx context.Context, h []byte, c string, q DailyQuery) (DailyReport, error) {
	return s.Repository.Daily(ctx, h, c, q)
}
func page(p int) int {
	if p < 1 {
		return 1
	}
	if p > 100000 {
		return 100000
	}
	return p
}
func (s Service) List(ctx context.Context, h []byte, c string, q Query) (Page[Session], error) {
	a, e := time.Parse("2006-01-02", q.StartsOn)
	b, ee := time.Parse("2006-01-02", q.EndsOn)
	q.Search = strings.TrimSpace(q.Search)
	q.Page = page(q.Page)
	if e != nil || ee != nil || a.After(b) || b.Sub(a) > 93*24*time.Hour || utf8.RuneCountInString(q.Search) > 100 {
		return Page[Session]{}, Invalid
	}
	return s.Repository.List(ctx, h, c, q)
}
func (s Service) Detail(ctx context.Context, h []byte, c, id, q string, p, ep int) (Detail, error) {
	if !uuid.MatchString(id) || utf8.RuneCountInString(q) > 100 {
		return Detail{}, Invalid
	}
	return s.Repository.Detail(ctx, h, c, id, strings.TrimSpace(q), page(p), page(ep))
}
func (s Service) Apply(ctx context.Context, h []byte, c, id string, cmd Command) (int, error) {
	cmd.Reason = strings.TrimSpace(cmd.Reason)
	if !uuid.MatchString(id) || !uuid.MatchString(cmd.RequestID) || cmd.ExpectedRevision < 0 || len(cmd.Marks) > 500 || utf8.RuneCountInString(cmd.Reason) > 1000 {
		return 0, Invalid
	}
	if cmd.Action == "assign" {
		if !uuid.MatchString(cmd.LeadID) || len(cmd.Marks) != 0 || cmd.Outcome != "" || cmd.Reason != "" {
			return 0, Invalid
		}
		return s.Repository.Apply(ctx, h, c, id, cmd)
	}
	if cmd.LeadID != "" {
		return 0, Invalid
	}
	if cmd.Action != "save" && cmd.Action != "finalize" && cmd.Action != "reopen" {
		return 0, Invalid
	}
	if cmd.Action != "save" && (cmd.Reason == "" || len(cmd.Marks) > 0) {
		return 0, Invalid
	}
	if cmd.Action == "save" && (len(cmd.Marks) == 0 || cmd.Outcome != "") {
		return 0, Invalid
	}
	if cmd.Action == "finalize" && cmd.Outcome != "held" && cmd.Outcome != "not_held" {
		return 0, Invalid
	}
	if cmd.Action == "reopen" && cmd.Outcome != "" {
		return 0, Invalid
	}
	seen := map[int64]bool{}
	for i := range cmd.Marks {
		m := &cmd.Marks[i]
		m.Note = strings.TrimSpace(m.Note)
		if m.AccountID < 1 || seen[m.AccountID] || utf8.RuneCountInString(m.Note) > 500 {
			return 0, Invalid
		}
		seen[m.AccountID] = true
		switch m.Status {
		case "present", "absent", "excused", "unmarked":
			if m.LateMinutes != 0 {
				return 0, Invalid
			}
		case "late":
			if m.LateMinutes < 1 || m.LateMinutes > 1440 {
				return 0, Invalid
			}
		default:
			return 0, Invalid
		}
	}
	return s.Repository.Apply(ctx, h, c, id, cmd)
}
