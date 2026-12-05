package identity

import (
	"context"
	"strings"
)

type Group struct {
	ID       string   `json:"id"`
	Title    string   `json:"title"`
	Members  []string `json:"members"`
	Features []string `json:"features"`
}
type IndividualRule struct {
	Username string `json:"username"`
	Feature  string `json:"feature"`
	Allowed  bool   `json:"allowed"`
}
type Policy struct {
	Revision    int64            `json:"revision"`
	Enabled     []string         `json:"enabled"`
	Groups      []Group          `json:"groups"`
	Individuals []IndividualRule `json:"individuals"`
}
type Decision struct {
	Code   string   `json:"code"`
	Title  string   `json:"title"`
	Reason string   `json:"reason"`
	Groups []string `json:"groups"`
}
type GroupStore interface {
	GroupPolicy(context.Context, []byte, string) (Policy, error)
	SaveGroupPolicy(context.Context, []byte, string, Policy) error
}

func (s *Service) GroupPolicy(ctx context.Context, token, center string) (Policy, error) {
	return s.store.GroupPolicy(ctx, digest(token), center)
}
func (s *Service) SaveGroupPolicy(ctx context.Context, token, center string, p Policy) error {
	if p.Revision < 1 || p.Groups == nil || p.Enabled == nil || p.Individuals == nil {
		return ErrInvalid
	}
	for i := range p.Groups {
		g := &p.Groups[i]
		g.Title = strings.TrimSpace(g.Title)
		if g.Title == "" || len([]rune(g.Title)) > 120 || g.ID == "" || g.Features == nil || g.Members == nil {
			return ErrInvalid
		}
	}
	return s.store.SaveGroupPolicy(ctx, digest(token), center, p)
}
