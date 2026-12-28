package identity

import (
	"context"
	"errors"
	"testing"
)

func TestAvatarTypeSniffing(t *testing.T) {
	cases := map[string][]byte{
		"image/png":  {0x89, 'P', 'N', 'G', '\r', '\n', 0x1a, '\n', 1},
		"image/jpeg": {0xff, 0xd8, 0xff, 0xe0},
		"image/webp": []byte("RIFF\x04\x00\x00\x00WEBP"),
		"":           []byte("<svg onload=alert(1)>"),
	}
	for want, data := range cases {
		if got := AvatarType(data); got != want {
			t.Fatalf("AvatarType(%q)=%q want %q", data, got, want)
		}
	}
}

func TestUpdateProfileValidation(t *testing.T) {
	s := &Service{}
	base := ProfileUpdate{Name: "نام نمونه", Mobile: "09123456789", Settings: DefaultSettings()}
	for _, p := range []ProfileUpdate{
		{Name: "ن", Mobile: base.Mobile, Settings: base.Settings},
		{Name: base.Name, Mobile: "08123456789", Settings: base.Settings},
		{Name: base.Name, Mobile: "0912345678", Settings: base.Settings},
		{Name: base.Name, Mobile: base.Mobile, Settings: ProfileSettings{Density: "huge", DateFormat: "jalali"}},
		{Name: base.Name, Mobile: base.Mobile, Settings: ProfileSettings{Density: "compact", DateFormat: "lunar"}},
	} {
		if _, err := s.UpdateProfile(context.Background(), "t", "school", p); !errors.Is(err, ErrInvalid) {
			t.Fatalf("expected ErrInvalid for %+v, got %v", p, err)
		}
	}
	if _, err := s.SetAvatar(context.Background(), "t", "school", []byte("not an image")); !errors.Is(err, ErrInvalid) {
		t.Fatalf("expected ErrInvalid avatar, got %v", err)
	}
}

type stubProfileStore struct {
	Store
	got ProfileUpdate
}

func (s *stubProfileStore) Profile(context.Context, []byte, string) (Profile, error) {
	return Profile{}, nil
}
func (s *stubProfileStore) UpdateProfile(_ context.Context, _ []byte, _ string, p ProfileUpdate) (Profile, error) {
	s.got = p
	return Profile{Name: p.Name}, nil
}
func (s *stubProfileStore) SetAvatar(context.Context, []byte, string, []byte, string) (int64, error) {
	return 0, nil
}
func (s *stubProfileStore) Avatar(context.Context, []byte, string) ([]byte, string, int64, error) {
	return nil, "", 0, nil
}
func (s *stubProfileStore) DeleteAvatar(context.Context, []byte, string) error { return nil }
func (s *stubProfileStore) DeleteOtherSessions(context.Context, []byte, string) (int, error) {
	return 0, nil
}

func TestUpdateProfileMobileOptional(t *testing.T) {
	store := &stubProfileStore{}
	s := &Service{store: store}
	// Empty mobile = keep current (owner cannot change it).
	if _, err := s.UpdateProfile(context.Background(), "t", "school",
		ProfileUpdate{Name: "نام نمونه", Settings: DefaultSettings()}); err != nil {
		t.Fatalf("empty mobile should be accepted, got %v", err)
	}
	if store.got.Mobile != "" {
		t.Fatalf("mobile should stay empty, got %q", store.got.Mobile)
	}
}

func TestChangeMemberMobileValidation(t *testing.T) {
	s := &Service{}
	active := true
	bad := "08123456789"
	if err := s.ChangeMember(context.Background(), "t", "school", "user",
		AccessChange{Role: "teacher", Active: &active, Grants: []string{}, Revision: 1, Mobile: &bad}); !errors.Is(err, ErrInvalid) {
		t.Fatalf("expected ErrInvalid for bad manager mobile, got %v", err)
	}
}
