package identity

import (
	"arezo/internal/mobile"
	"bytes"
	"context"
	"strings"
)

// ProfileSettings are per-account preferences persisted as jsonb.
type ProfileSettings struct {
	NotifySMS   bool   `json:"notifySms"`
	NotifyInApp bool   `json:"notifyInApp"`
	NotifyPush  bool   `json:"notifyPush"`
	Density     string `json:"density"`    // comfortable | compact
	DateFormat  string `json:"dateFormat"` // jalali | gregorian | both
	ShowMobile  bool   `json:"showMobile"`
}

func DefaultSettings() ProfileSettings {
	return ProfileSettings{NotifySMS: true, NotifyInApp: true, NotifyPush: true, Density: "comfortable", DateFormat: "jalali"}
}

type Profile struct {
	Username      string          `json:"username"`
	Name          string          `json:"name"`
	Mobile        string          `json:"mobile"`
	Role          string          `json:"role"`
	RoleTitle     string          `json:"roleTitle"`
	Center        string          `json:"center"`
	CenterTitle   string          `json:"centerTitle"`
	HasAvatar     bool            `json:"hasAvatar"`
	AvatarVersion int64           `json:"avatarVersion"`
	CanEditName   bool            `json:"canEditName"`
	Sessions      int             `json:"sessions"`
	Settings      ProfileSettings `json:"settings"`
}

type ProfileUpdate struct {
	Name     string          `json:"name"`
	Mobile   string          `json:"mobile"`
	Settings ProfileSettings `json:"settings"`
}

const MaxAvatarBytes = 2 << 20

// AvatarType sniffs PNG/JPEG/WebP magic bytes; anything else is rejected.
func AvatarType(data []byte) string {
	switch {
	case bytes.HasPrefix(data, []byte{0x89, 'P', 'N', 'G', '\r', '\n', 0x1a, '\n'}):
		return "image/png"
	case len(data) > 3 && data[0] == 0xff && data[1] == 0xd8 && data[2] == 0xff:
		return "image/jpeg"
	case len(data) >= 12 && string(data[:4]) == "RIFF" && string(data[8:12]) == "WEBP":
		return "image/webp"
	}
	return ""
}

type ProfileStore interface {
	Profile(context.Context, []byte, string) (Profile, error)
	UpdateProfile(context.Context, []byte, string, ProfileUpdate) (Profile, error)
	SetAvatar(context.Context, []byte, string, []byte, string) (int64, error)
	Avatar(context.Context, []byte, string) ([]byte, string, int64, error)
	DeleteAvatar(context.Context, []byte, string) error
	DeleteOtherSessions(context.Context, []byte, string) (int, error)
}

func (s *Service) Profile(ctx context.Context, token, center string) (Profile, error) {
	if center == "" {
		return Profile{}, ErrDenied
	}
	return s.store.Profile(ctx, digest(token), center)
}

func (s *Service) UpdateProfile(ctx context.Context, token, center string, p ProfileUpdate) (Profile, error) {
	p.Name = strings.TrimSpace(p.Name)
	// Mobile is read-only for the account owner: only a system manager may
	// change it (members.manage). An empty value means "keep current"; a
	// different value is rejected by the store against the stored number.
	if strings.TrimSpace(p.Mobile) != "" {
		p.Mobile = mobile.Phone(p.Mobile)
		if p.Mobile == "" {
			return Profile{}, ErrInvalid
		}
	}
	if center == "" || len([]rune(p.Name)) < 2 || len([]rune(p.Name)) > 120 {
		return Profile{}, ErrInvalid
	}
	if p.Settings.Density != "comfortable" && p.Settings.Density != "compact" {
		return Profile{}, ErrInvalid
	}
	switch p.Settings.DateFormat {
	case "jalali", "gregorian", "both":
	default:
		return Profile{}, ErrInvalid
	}
	return s.store.UpdateProfile(ctx, digest(token), center, p)
}

func (s *Service) SetAvatar(ctx context.Context, token, center string, data []byte) (int64, error) {
	typ := AvatarType(data)
	if center == "" || typ == "" || len(data) == 0 || len(data) > MaxAvatarBytes {
		return 0, ErrInvalid
	}
	return s.store.SetAvatar(ctx, digest(token), center, data, typ)
}

func (s *Service) Avatar(ctx context.Context, token, center string) ([]byte, string, int64, error) {
	return s.store.Avatar(ctx, digest(token), center)
}
func (s *Service) DeleteAvatar(ctx context.Context, token, center string) error {
	return s.store.DeleteAvatar(ctx, digest(token), center)
}
func (s *Service) DeleteOtherSessions(ctx context.Context, token, center string) (int, error) {
	return s.store.DeleteOtherSessions(ctx, digest(token), center)
}
