package identity

import (
	"context"
	"strings"
)

type NewRole struct {
	Title  string   `json:"title"`
	Grants []string `json:"grants"`
}
type RoleStore interface {
	CreateRole(context.Context, []byte, string, NewRole) error
}

func (s *Service) CreateRole(ctx context.Context, token, center string, p NewRole) error {
	p.Title = strings.TrimSpace(p.Title)
	if p.Title == "" || len([]rune(p.Title)) > 80 || p.Grants == nil {
		return ErrInvalid
	}
	return s.store.CreateRole(ctx, digest(token), center, p)
}
