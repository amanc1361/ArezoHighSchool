package identity

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"strings"
	"time"
)

var ErrDenied = errors.New("access denied")

// ErrLimited reports a temporary lockout after too many failed attempts.
var ErrLimited = errors.New("temporarily locked after too many failed attempts")

// LimitedError carries the remaining lockout so the API can send
// Retry-After. It matches ErrLimited with errors.Is.
type LimitedError struct{ RetryAfter time.Duration }

func (e *LimitedError) Error() string { return ErrLimited.Error() }
func (e *LimitedError) Is(target error) bool {
	return target == ErrLimited
}

type Center struct {
	Slug        string `json:"slug"`
	Title       string `json:"title"`
	Description string `json:"description"`
}
type Workspace struct {
	HasAvatar       bool       `json:"hasAvatar"`
	AvatarVersion   int64      `json:"avatarVersion"`
	Density         string     `json:"density"`
	HasFamilyLinks  bool       `json:"hasFamilyLinks"`
	HasMobile       bool       `json:"hasMobile"`
	SMSAdmin        bool       `json:"smsAdmin"`
	OnlineClass     bool       `json:"onlineClass"`
	CandidateGroups bool       `json:"candidateGroups"`
	Features        []Decision `json:"features"`
	Grants          []string   `json:"grants"`
	Center          Center     `json:"center"`
	Name            string     `json:"name"`
	Role            string     `json:"role"`
	RoleTitle       string     `json:"roleTitle"`
}
type Store interface {
	ProfileStore
	RoleStore
	GroupStore
	MemberStore
	Centers(context.Context) ([]Center, error)
	Issue(ctx context.Context, username, password, center string, hash []byte, expires time.Time, ip string) error
	Current(ctx context.Context, hash []byte, center string) (Workspace, error)
	Remove(ctx context.Context, hash []byte) error
}
type Service struct {
	store Store
	ttl   time.Duration
}

func New(s Store, ttl time.Duration) *Service                    { return &Service{s, ttl} }
func (s *Service) Centers(ctx context.Context) ([]Center, error) { return s.store.Centers(ctx) }
func digest(token string) []byte {
	sum := sha256.Sum256([]byte(token))
	return sum[:]
}

// Login authenticates one account in one center. ip is the client address
// used for rate limiting (per account and per IP, with temporary lockout);
// it may be empty for internal callers, which skips only the IP bucket.
func (s *Service) Login(ctx context.Context, username, password, center, ip string) (string, error) {
	username = strings.TrimSpace(username)
	if username == "" || password == "" || center == "" || len(password) > 72 {
		return "", ErrDenied
	}
	raw := make([]byte, 32)
	if _, err := rand.Read(raw); err != nil {
		return "", err
	}
	token := base64.RawURLEncoding.EncodeToString(raw)
	if err := s.store.Issue(ctx, username, password, center, digest(token), time.Now().Add(s.ttl), ip); err != nil {
		return "", err
	}
	return token, nil
}
func (s *Service) Workspace(ctx context.Context, token, center string) (Workspace, error) {
	return s.store.Current(ctx, digest(token), center)
}
func (s *Service) Logout(ctx context.Context, token string) error {
	return s.store.Remove(ctx, digest(token))
}
