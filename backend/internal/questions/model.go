// Package questions owns immutable bank question versions and their private images.
package questions

import (
	"context"
	"errors"
	"regexp"
	"strings"
)

var Invalid = errors.New("invalid question")
var Conflict = errors.New("question changed")
var Missing = errors.New("question unavailable")

type Content struct {
	Prompt       string   `json:"prompt"`
	Choices      []string `json:"choices"`
	ImageID      string   `json:"imageId"`
	Alt          string   `json:"alt"`
	CourseID     string   `json:"courseId"`
	TopicID      string   `json:"topicId"`
	Subject      string   `json:"subject"`
	Topic        string   `json:"topic"`
	Skill        string   `json:"skill"`
	Source       string   `json:"source"`
	Difficulty   string   `json:"difficulty"`
	Points100    int      `json:"points100"`
	FixedOptions bool     `json:"fixedOptions"`
}
type Command struct {
	RequestID       string  `json:"requestId"`
	ExpectedVersion int     `json:"expectedVersion"`
	Content         Content `json:"content"`
	Key             int     `json:"key"`
}
type Version struct {
	ID        string  `json:"id"`
	Version   int     `json:"version"`
	Content   Content `json:"content"`
	Key       *int    `json:"key,omitempty"`
	Author    string  `json:"author"`
	CreatedAt string  `json:"createdAt"`
	CanEdit   bool    `json:"canEdit"`
}
type Item struct {
	NeedsMapping bool   `json:"needsMapping"`
	ID           string `json:"id"`
	Version      int    `json:"version"`
	Prompt       string `json:"prompt"`
	Subject      string `json:"subject"`
	Author       string `json:"author"`
	HasImage     bool   `json:"hasImage"`
}
type Page struct {
	Items    []Item `json:"items"`
	Total    int    `json:"total"`
	Page     int    `json:"page"`
	PageSize int    `json:"pageSize"`
}
type Query struct {
	Search string
	Page   int
}
type Repository interface {
	Save(context.Context, []byte, string, string, Command) (Version, error)
	Read(context.Context, []byte, string, string, int) (Version, error)
	List(context.Context, []byte, string, Query) (Page, error)
}
type Service struct{ Repository Repository }

var uuid = regexp.MustCompile("^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$")

func valid(c Command) bool {
	p := c.Content
	if !uuid.MatchString(c.RequestID) || c.ExpectedVersion < 0 || strings.TrimSpace(p.Prompt) == "" || len(p.Prompt) > 20000 || len(p.Choices) < 2 || len(p.Choices) > 8 || c.Key < 0 || c.Key >= len(p.Choices) || p.Points100 < 1 || p.Points100 > 100000 {
		return false
	}
	if !uuid.MatchString(p.CourseID) {
		return false
	}
	for _, v := range []string{p.Skill} {
		if strings.TrimSpace(v) == "" || len(v) > 300 {
			return false
		}
	}
	for _, v := range p.Choices {
		if strings.TrimSpace(v) == "" || len(v) > 4000 {
			return false
		}
	}
	if len(p.Source) > 2000 || len(p.Alt) > 2000 {
		return false
	}
	if p.ImageID != "" && (!uuid.MatchString(p.ImageID) || strings.TrimSpace(p.Alt) == "") {
		return false
	}
	return p.Difficulty == "easy" || p.Difficulty == "medium" || p.Difficulty == "hard"
}
func (s Service) Save(ctx context.Context, hash []byte, center, id string, c Command) (Version, error) {
	if !valid(c) || (id != "" && !uuid.MatchString(id)) || (id == "" && c.ExpectedVersion != 0) || (id != "" && c.ExpectedVersion < 1) {
		return Version{}, Invalid
	}
	return s.Repository.Save(ctx, hash, center, id, c)
}
func (s Service) Read(ctx context.Context, hash []byte, center, id string, v int) (Version, error) {
	if !uuid.MatchString(id) || v < 0 {
		return Version{}, Missing
	}
	return s.Repository.Read(ctx, hash, center, id, v)
}
func (s Service) List(ctx context.Context, hash []byte, center string, q Query) (Page, error) {
	if q.Page < 1 {
		q.Page = 1
	}
	if q.Page > 100000 {
		q.Page = 100000
	}
	q.Search = strings.NewReplacer("ي", "ی", "ك", "ک").Replace(strings.TrimSpace(q.Search))
	return s.Repository.List(ctx, hash, center, q)
}
