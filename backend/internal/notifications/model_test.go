package notifications

import (
	"strings"
	"testing"
	"time"
)

func TestQuietHours(t *testing.T) {
	loc, _ := time.LoadLocation("Asia/Tehran")
	cfg := Default("attendance.finalized")
	cfg.QuietStart = 22 * 60
	cfg.QuietEnd = 8 * 60
	at := time.Date(2026, 12, 12, 23, 30, 0, 0, loc)
	want := time.Date(2026, 12, 13, 8, 0, 0, 0, loc)
	if got := nextAllowed(at, cfg); !got.Equal(want) {
		t.Fatal(got, want)
	}
	cfg.Weekdays = []int{int(time.Monday)}
	want = time.Date(2026, 12, 14, 8, 0, 0, 0, loc)
	if got := nextAllowed(at, cfg); !got.Equal(want) {
		t.Fatal(got, want)
	}
	cfg.QuietStart = 0
	cfg.QuietEnd = 0
	want = time.Date(2026, 12, 14, 0, 0, 0, 0, loc)
	if got := nextAllowed(at, cfg); !got.Equal(want) {
		t.Fatal(got, want)
	}
}
func TestTemplateValidation(t *testing.T) {
	cfg := Default("attendance.finalized")
	if e := cfg.Validate("attendance"); e != nil {
		t.Fatal(e)
	}
	cfg.SMS = "{privateNote}"
	if cfg.Validate("attendance") == nil {
		t.Fatal("unknown variable accepted")
	}
	cfg = Default("attendance.finalized")
	cfg.Weekdays = []int{1, 1}
	if cfg.Validate("attendance") == nil {
		t.Fatal("duplicate day")
	}
	cfg = Default("exam.result")
	cfg.Audiences = []string{"guardian"}
	if cfg.Validate("exam") == nil {
		t.Fatal("unsupported exam guardian")
	}
	cfg = Default("attendance.finalized")
	cfg.SMS = strings.Repeat("آ", 481)
	if cfg.Validate("attendance") == nil {
		t.Fatal("overlong unicode template")
	}
}

func TestTuitionNotificationPrivacy(t *testing.T) {
	for _, kind := range []string{"tuition.issued", "tuition.paid", "tuition.reversed"} {
		c := Default(kind)
		c.Channels = []string{"sms", "inapp"}
		if err := c.Validate("tuition"); err != nil {
			t.Fatalf("%s: %v", kind, err)
		}
		for _, aud := range []string{"teacher", "guardian", "admin", "owner", "helper"} {
			c.Audiences = []string{"student", aud}
			if c.Validate("tuition") == nil {
				t.Errorf("%s unexpectedly permits %s", kind, aud)
			}
		}
	}
}
