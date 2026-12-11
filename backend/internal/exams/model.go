// Package exams owns exam drafts, publication snapshots and audience policies.
package exams

import (
	"arezo/internal/exams/assembly"
	"arezo/internal/questions"
	"arezo/internal/questions/questiontype"
	"context"
	"encoding/json"
	"errors"
	"regexp"
	"strings"
)

var Unmapped = errors.New("question needs education mapping")
var Invalid = errors.New("invalid exam")
var Conflict = errors.New("exam changed or already published")
var Missing = errors.New("exam unavailable")

type Selection struct {
	ID      string `json:"id"`
	Version int    `json:"version"`
}
type Content struct {
	AssemblyDraft *assembly.Request `json:"assemblyDraft,omitempty"`
	Sections      []Section         `json:"sections,omitempty"`
	Rules         *Rules            `json:"rules,omitempty"`
	Marking       *Scoring          `json:"marking,omitempty"`
	SelectionPlan *SelectionPlan    `json:"selectionPlan,omitempty"`
	YearID        string            `json:"yearId"`
	Classes       []string          `json:"classes"`
	Offerings     []string          `json:"offerings"`
	Title         string            `json:"title"`
	Instructions  string            `json:"instructions"`
	OpensLocal    string            `json:"opensLocal"`
	ClosesLocal   string            `json:"closesLocal"`
	Minutes       int               `json:"minutes"`
	Groups        []string          `json:"groups"`
	Users         []string          `json:"users"`
	Questions     []Selection       `json:"questions"`
}
type Command struct {
	RequestID        string  `json:"requestId"`
	ExpectedRevision int     `json:"expectedRevision"`
	Content          Content `json:"content"`
}
type Question struct {
	Kind          questiontype.Kind          `json:"kind,omitempty"`
	FormatVersion int                        `json:"formatVersion,omitempty"`
	Body          json.RawMessage            `json:"body,omitempty"`
	Reference     *questions.SharedReference `json:"reference,omitempty"`
	NeedsMapping  bool                       `json:"needsMapping"`
	ID            string                     `json:"id"`
	Version       int                        `json:"version"`
	Prompt        string                     `json:"prompt"`
	Choices       []string                   `json:"choices"`
	ImageID       string                     `json:"imageId"`
	Alt           string                     `json:"alt"`
	Subject       string                     `json:"subject"`
	Points100     int                        `json:"points100"`
	FixedOptions  bool                       `json:"fixedOptions"`
}
type Scoring struct {
	Version  int    `json:"version"`
	Method   string `json:"method"`
	Wrong100 int    `json:"wrong100"`
	Blank100 int    `json:"blank100"`
}
type Preview struct {
	Scoring     Scoring    `json:"scoring"`
	ID          string     `json:"id"`
	Revision    int        `json:"revision"`
	Author      string     `json:"author"`
	PublishedAt string     `json:"publishedAt"`
	Content     Content    `json:"content"`
	Questions   []Question `json:"questions"`
	Points100   int        `json:"points100"`
	Images      int        `json:"images"`
	Timezone    string     `json:"timezone"`
	OpensAt     string     `json:"opensAt"`
	ClosesAt    string     `json:"closesAt"`
	Audience    int        `json:"audience"`
	Warnings    []string   `json:"warnings"`
	CanEdit     bool       `json:"canEdit"`
	CanPublish  bool       `json:"canPublish"`
}
type List struct {
	Items    []Summary `json:"items"`
	Total    int       `json:"total"`
	Page     int       `json:"page"`
	PageSize int       `json:"pageSize"`
}
type Summary struct {
	ID        string `json:"id"`
	Title     string `json:"title"`
	Published bool   `json:"published"`
	Minutes   int    `json:"minutes"`
	Count     int    `json:"count"`
}
type Option struct {
	ID    string `json:"id"`
	Title string `json:"title"`
}
type Options struct {
	Groups   []Option `json:"groups"`
	Users    []Option `json:"users"`
	Timezone string   `json:"timezone"`
}
type Repository interface {
	ReadAudience(context.Context, []byte, string, string, AudienceQuery) (AudiencePage[AudiencePerson], error)
	AudienceSources(context.Context, []byte, string, AudienceQuery) (AudiencePage[AudienceChoice], error)
	AudiencePreview(context.Context, []byte, string, Content, AudienceQuery) (AudiencePage[AudiencePerson], error)
	Save(context.Context, []byte, string, string, Command) (Preview, error)
	Read(context.Context, []byte, string, string) (Preview, error)
	Publish(context.Context, []byte, string, string, int) (Preview, error)
	List(context.Context, []byte, string, string, int) (List, error)
	AudienceOptions(context.Context, []byte, string, string) (Options, error)
}
type ImageReader interface {
	LoadReference(context.Context, string, string, string, int) (string, []byte, error)
}
type Service struct {
	Repository Repository
	Images     ImageReader
}

var uuid = regexp.MustCompile("^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$")

func valid(c Command) bool {
	p := c.Content
	if !uuid.MatchString(c.RequestID) || c.ExpectedRevision < 0 || len(p.Title) > 500 || len(p.Instructions) > 12000 || p.Minutes < 0 || p.Minutes > 1440 || len(p.Questions) < 0 || len(p.Questions) > 200 || p.Groups == nil || p.Users == nil || len(p.Groups) > 100 || len(p.Users) > 1000 {
		return false
	}
	seen := map[string]bool{}
	for _, q := range p.Questions {
		if !uuid.MatchString(q.ID) || q.Version < 1 || seen[q.ID] {
			return false
		}
		seen[q.ID] = true
	}
	seen = map[string]bool{}
	for _, g := range p.Groups {
		if !uuid.MatchString(g) || seen[g] {
			return false
		}
		seen[g] = true
	}
	seen = map[string]bool{}
	for _, u := range p.Users {
		if u == "" || len(u) > 100 || seen[u] {
			return false
		}
		seen[u] = true
	}
	for _, ids := range [][]string{p.Classes, p.Offerings} {
		if len(ids) > 100 {
			return false
		}
		seen = map[string]bool{}
		for _, id := range ids {
			if !uuid.MatchString(id) || seen[id] {
				return false
			}
			seen[id] = true
		}
	}
	if len(p.Classes)+len(p.Offerings) > 0 && !uuid.MatchString(p.YearID) {
		return false
	}
	return validBuilder(p)
}
func (s Service) Save(ctx context.Context, h []byte, center, id string, c Command) (Preview, error) {
	if !valid(c) || (id == "" && c.ExpectedRevision != 0) || (id != "" && (!uuid.MatchString(id) || c.ExpectedRevision < 1)) {
		return Preview{}, Invalid
	}
	c.Content = orderSections(c.Content)
	return s.Repository.Save(ctx, h, center, id, c)
}
func (s Service) Read(ctx context.Context, h []byte, center, id string) (Preview, error) {
	if !uuid.MatchString(id) {
		return Preview{}, Missing
	}
	return s.Repository.Read(ctx, h, center, id)
}
func (s Service) Publish(ctx context.Context, h []byte, center, id string, v int) (Preview, error) {
	if !uuid.MatchString(id) || v < 1 {
		return Preview{}, Invalid
	}
	return s.Repository.Publish(ctx, h, center, id, v)
}
func (s Service) List(ctx context.Context, h []byte, center, q string, page int) (List, error) {
	if page < 1 {
		page = 1
	}
	if page > 100000 {
		page = 100000
	}
	return s.Repository.List(ctx, h, center, strings.NewReplacer("ي", "ی", "ك", "ک").Replace(strings.TrimSpace(q)), page)
}
func (s Service) AudienceOptions(ctx context.Context, h []byte, center, q string) (Options, error) {
	return s.Repository.AudienceOptions(ctx, h, center, strings.TrimSpace(q))
}

func (s Service) Image(ctx context.Context, h []byte, center, id, imageID string) (string, []byte, error) {
	p, e := s.Read(ctx, h, center, id)
	if e != nil {
		return "", nil, e
	}
	for _, q := range p.Questions {
		if q.ImageID == imageID || (q.Reference != nil && q.Reference.ImageID == imageID) {
			return s.Images.LoadReference(ctx, center, imageID, q.ID, q.Version)
		}
	}
	return "", nil, Missing
}
