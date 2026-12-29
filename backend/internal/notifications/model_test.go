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

func TestTaskNotificationDefaults(t *testing.T) {
	pushKinds := []string{"task.reminder", "task.review", "task.approved", "task.returned", "task.comment"}
	for _, kind := range pushKinds {
		c := Default(kind)
		if !contains(c.Channels, "inapp") || !contains(c.Channels, "push") || contains(c.Channels, "sms") {
			t.Errorf("%s channels=%v want inapp+push", kind, c.Channels)
		}
		if err := c.Validate("task"); err != nil {
			t.Errorf("%s default invalid: %v", kind, err)
		}
	}
	for _, kind := range []string{"task.assigned", "task.overdue"} {
		c := Default(kind)
		if len(c.Channels) != 1 || c.Channels[0] != "inapp" {
			t.Errorf("%s channels=%v want inapp only", kind, c.Channels)
		}
		if err := c.Validate("task"); err != nil {
			t.Errorf("%s default invalid: %v", kind, err)
		}
	}
	if got := Default("task.review").Audiences; !contains(got, "approver") {
		t.Errorf("task.review audiences=%v want approver", got)
	}
	for _, kind := range []string{"task.assigned", "task.overdue", "task.comment"} {
		got := Default(kind).Audiences
		for _, aud := range []string{"owner", "helper", "approver"} {
			if !contains(got, aud) {
				t.Errorf("%s audiences=%v missing %s", kind, got, aud)
			}
		}
	}
	c := Default("task.review")
	c.Audiences = []string{"owner", "helper", "approver"}
	if err := c.Validate("task"); err != nil {
		t.Errorf("approver audience rejected: %v", err)
	}
	c.Audiences = []string{"student"}
	if c.Validate("task") == nil {
		t.Error("student audience accepted for task scope")
	}
}
