package identity

import (
	"arezo/internal/mobile"
	"context"
	"errors"
	"regexp"
	"strings"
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
	Mobile    string     `json:"mobile,omitempty"`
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
	Total       int                 `json:"total"`
	Page        int                 `json:"page"`
	PageSize    int                 `json:"pageSize"`
	Features    []Choice            `json:"features"`
	Members     []Member            `json:"members"`
	Roles       []Choice            `json:"roles"`
	Permissions []Permission        `json:"permissions"`
	Pending     []PendingInvitation `json:"pending"`
}
type PendingInvitation struct {
	Username string `json:"username"`
	Name     string `json:"name"`
	Role     string `json:"role"`
	Mobile   string `json:"mobile"`
}
type AccessChange struct {
	Role     string   `json:"role"`
	Active   *bool    `json:"active"`
	Grants   []string `json:"grants"`
	Revision int64    `json:"revision"`
	// Mobile, when present, is the member's new mobile number. Only a
	// system manager (members.manage) may set it; owners cannot change
	// their own number from their profile.
	Mobile *string `json:"mobile,omitempty"`
}
type NewMember struct {
	Role         string `json:"role"`
	Name         string `json:"name"`
	Username     string `json:"username"`
	Mobile       string `json:"mobile"`
	Password     string `json:"password"`
	Confirmation string `json:"confirmation"`
}
type PasswordReset struct {
	Password     string `json:"password"`
	Confirmation string `json:"confirmation"`
}
type PasswordChange struct {
	CurrentPassword string `json:"currentPassword"`
	Password        string `json:"password"`
	Confirmation    string `json:"confirmation"`
}

var memberUsername = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9_.-]{2,39}$`)

func validPassword(password string) bool {
	return len([]rune(password)) >= 8 && len(password) <= 72 && !strings.ContainsRune(password, 0)
}
func (p PasswordReset) valid() bool { return validPassword(p.Password) && p.Password == p.Confirmation }

type MemberStore interface {
	Directory(context.Context, []byte, string, MemberQuery) (Directory, error)
	ChangeMember(context.Context, []byte, string, string, AccessChange) error
	CreateMember(context.Context, []byte, string, NewMember) error
	ResetMemberPassword(context.Context, []byte, string, string, PasswordReset) error
	ChangePassword(context.Context, []byte, string, PasswordChange) error
}

func (s *Service) Directory(ctx context.Context, token, center string, q MemberQuery) (Directory, error) {
	return s.store.Directory(ctx, digest(token), center, q)
}
func (s *Service) ChangeMember(ctx context.Context, token, center, user string, p AccessChange) error {
	if p.Role == "" || p.Active == nil || p.Revision < 1 || p.Grants == nil {
		return ErrInvalid
	}
	if p.Mobile != nil {
		normalized := mobile.Phone(*p.Mobile)
		if normalized == "" {
			return ErrInvalid
		}
		p.Mobile = &normalized
	}
	return s.store.ChangeMember(ctx, digest(token), center, user, p)
}
func (s *Service) CreateMember(ctx context.Context, token, center string, p NewMember) error {
	p.Name = strings.TrimSpace(p.Name)
	p.Username = strings.TrimSpace(p.Username)
	p.Mobile = mobile.Phone(p.Mobile)
	if center == "" || p.Role == "" || p.Name == "" || p.Mobile == "" || len([]rune(p.Name)) > 120 || !memberUsername.MatchString(p.Username) || !(PasswordReset{p.Password, p.Confirmation}).valid() {
		return ErrInvalid
	}
	return s.store.CreateMember(ctx, digest(token), center, p)
}
func (s *Service) ResetMemberPassword(ctx context.Context, token, center, user string, p PasswordReset) error {
	if center == "" || user == "" || !p.valid() {
		return ErrInvalid
	}
	return s.store.ResetMemberPassword(ctx, digest(token), center, user, p)
}
func (s *Service) ChangePassword(ctx context.Context, token, center string, p PasswordChange) error {
	if center == "" || p.CurrentPassword == "" || !(PasswordReset{p.Password, p.Confirmation}).valid() {
		return ErrInvalid
	}
	return s.store.ChangePassword(ctx, digest(token), center, p)
}

type Permission struct {
	Choice
	Category    string `json:"category"`
	Scope       string `json:"scope"`
	Implemented bool   `json:"implemented"`
}
