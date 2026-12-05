package identity

import (
	"context"
	"errors"
)

var ErrConflict = errors.New("membership revision conflict")
var ErrInvalid = errors.New("invalid membership change")
var ErrMissing = errors.New("membership not found")
var ErrLastAdmin = errors.New("last active administrator")

type Choice struct {
	Grants []string `json:"grants,omitempty"`
	Code   string   `json:"code"`
	Title  string   `json:"title"`
}
type Member struct {
	Decisions []Decision `json:"decisions"`
	Username  string     `json:"username"`
	Name      string     `json:"name"`
	Role      string     `json:"role"`
	Active    bool       `json:"active"`
	Grants    []string   `json:"grants"`
	Revision  int64      `json:"revision"`
}
type MemberQuery struct {
	Search, Username string
	Page             int
}

type Directory struct {
	Total       int          `json:"total"`
	Page        int          `json:"page"`
	PageSize    int          `json:"pageSize"`
	Features    []Choice     `json:"features"`
	Members     []Member     `json:"members"`
	Roles       []Choice     `json:"roles"`
	Permissions []Permission `json:"permissions"`
}
type AccessChange struct {
	Role     string   `json:"role"`
	Active   *bool    `json:"active"`
	Grants   []string `json:"grants"`
	Revision int64    `json:"revision"`
}
type MemberStore interface {
	Directory(context.Context, []byte, string, MemberQuery) (Directory, error)
	ChangeMember(context.Context, []byte, string, string, AccessChange) error
}

func (s *Service) Directory(ctx context.Context, token, center string, q MemberQuery) (Directory, error) {
	return s.store.Directory(ctx, digest(token), center, q)
}
func (s *Service) ChangeMember(ctx context.Context, token, center, user string, p AccessChange) error {
	if p.Role == "" || p.Active == nil || p.Revision < 1 || p.Grants == nil {
		return ErrInvalid
	}
	return s.store.ChangeMember(ctx, digest(token), center, user, p)
}

type Permission struct {
	Choice
	Category    string `json:"category"`
	Scope       string `json:"scope"`
	Implemented bool   `json:"implemented"`
}
