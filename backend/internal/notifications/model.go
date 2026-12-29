package notifications

import (
	"errors"
	"fmt"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"
)

var Invalid = errors.New("invalid notification settings")
var Conflict = errors.New("notification revision conflict")

type Config struct {
	RequiresApproval   bool     `json:"requiresApproval"`
	AttendanceStatuses []string `json:"attendanceStatuses"`
	Enabled            bool     `json:"enabled"`
	Channels           []string `json:"channels"`
	Audiences          []string `json:"audiences"`
	Title              string   `json:"title"`
	Body               string   `json:"body"`
	SMS                string   `json:"sms"`
	DelayMinutes       int      `json:"delayMinutes"`
	QuietStart         int      `json:"quietStart"`
	QuietEnd           int      `json:"quietEnd"`
	Weekdays           []int    `json:"weekdays"`
	ExpireHours        int      `json:"expireHours"`
	MaxAttempts        int      `json:"maxAttempts"`
}
type Rule struct {
	Kind     string `json:"kind"`
	Title    string `json:"title"`
	Category string `json:"category"`
	Scope    string `json:"scope"`
	Revision int    `json:"revision"`
	Config   Config `json:"config"`
}
type Change struct {
	Revision  int    `json:"revision"`
	RequestID string `json:"requestId"`
	Config    Config `json:"config"`
}
type Delivery struct {
	SourceURL  string    `json:"sourceUrl"`
	Recipient  string    `json:"recipient"`
	Subject    string    `json:"subject"`
	ID         string    `json:"id"`
	Kind       string    `json:"kind"`
	EventTitle string    `json:"eventTitle"`
	Channel    string    `json:"channel"`
	State      string    `json:"state"`
	Title      string    `json:"title"`
	Body       string    `json:"body"`
	Audience   string    `json:"audience"`
	DueAt      time.Time `json:"dueAt"`
	UpdatedAt  time.Time `json:"updatedAt"`
	Attempts   int       `json:"attempts"`
	Read       bool      `json:"read"`
	Detail     string    `json:"detail"`
	ProviderID string    `json:"providerId"`
}

var variables = regexp.MustCompile(`\{[^{}]*\}`)
var uuid = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)

func Default(kind string) Config {
	a := []string{"student", "guardian"}
	if strings.HasPrefix(kind, "task.") {
		// Collaborators use the helper audience. Review goes to the
		// approver (and collaborators); approval/return go back to the
		// owner and collaborators; the rest reach every participant.
		// The actor is already excluded at capture time where relevant.
		switch kind {
		case "task.review":
			a = []string{"approver", "helper"}
		case "task.approved", "task.returned", "task.reminder":
			a = []string{"owner", "helper"}
		default: // task.assigned, task.overdue, task.comment
			a = []string{"owner", "helper", "approver"}
		}
	}
	if kind == "submission.received" {
		a = []string{"teacher"}
	}
	if strings.HasPrefix(kind, "exam.") || strings.HasPrefix(kind, "tuition.") {
		a = []string{"student"}
	}
	channels := []string{"inapp"}
	// Push is on by default for time-sensitive events; SMS stays opt-in
	// (a manager can add it per kind, e.g. only for task.overdue).
	// task.assigned/task.overdue stay in-app only by default.
	if strings.HasPrefix(kind, "attendance.") || strings.HasPrefix(kind, "session.") ||
		kind == "grade.released" || kind == "exam.result" ||
		kind == "task.reminder" || kind == "task.review" || kind == "task.approved" ||
		kind == "task.returned" || kind == "task.comment" {
		channels = append(channels, "push")
	}
	return Config{AttendanceStatuses: []string{"present", "absent", "late", "excused"}, Channels: channels, Audiences: a, Title: "{event}", Body: "{center}؛ {event}. برای مشاهدهٔ جزئیات وارد سامانه شوید.", SMS: "{center}؛ {event}. جزئیات در سامانه.", Weekdays: []int{0, 1, 2, 3, 4, 5, 6}, ExpireHours: 48, MaxAttempts: 3}
}
func (c Config) Validate(scope string) error {
	if scope == "attendance" && (len(c.AttendanceStatuses) == 0 || len(c.AttendanceStatuses) > 4) {
		return Invalid
	}
	seenStatus := map[string]bool{}
	for _, status := range c.AttendanceStatuses {
		if !contains([]string{"present", "absent", "late", "excused"}, status) || seenStatus[status] {
			return Invalid
		}
		seenStatus[status] = true
	}
	if c.DelayMinutes < 0 || c.DelayMinutes > 10080 || c.QuietStart < 0 || c.QuietStart > 1439 || c.QuietEnd < 0 || c.QuietEnd > 1439 || c.ExpireHours < 1 || c.ExpireHours > 168 || c.MaxAttempts < 1 || c.MaxAttempts > 5 {
		return Invalid
	}
	if len(c.Weekdays) == 0 || len(c.Weekdays) > 7 || len(c.Channels) == 0 || len(c.Channels) > 3 || len(c.Audiences) == 0 || len(c.Audiences) > 4 {
		return Invalid
	}
	seen := map[int]bool{}
	for _, d := range c.Weekdays {
		if d < 0 || d > 6 || seen[d] {
			return Invalid
		}
		seen[d] = true
	}
	allowedAudiences := []string{"student", "guardian", "teacher", "admin"}
	if scope == "tuition" {
		allowedAudiences = []string{"student"}
	}
	if scope == "task" {
		allowedAudiences = []string{"owner", "helper", "approver"}
	}
	for _, p := range []struct{ values, allowed []string }{{c.Channels, []string{"inapp", "sms", "push"}}, {c.Audiences, allowedAudiences}} {
		seen := map[string]bool{}
		for _, v := range p.values {
			if !contains(p.allowed, v) || seen[v] {
				return Invalid
			}
			seen[v] = true
		}
	}
	if scope == "exam" && (contains(c.Audiences, "guardian") || contains(c.Audiences, "teacher")) {
		return fmt.Errorf("%w: این رویداد فقط هنرجو و مدیر دارد", Invalid)
	}
	for i, s := range []string{c.Title, c.Body, c.SMS} {
		limit := 2000
		if i == 0 {
			limit = 120
		}
		if i == 2 {
			limit = 480
		}
		if utf8.RuneCountInString(s) > limit || strings.TrimSpace(s) == "" {
			return Invalid
		}
		rest := variables.ReplaceAllStringFunc(s, func(v string) string {
			if contains([]string{"{event}", "{center}", "{date}"}, v) {
				return ""
			}
			return v
		})
		if strings.ContainsAny(rest, "{}") {
			return fmt.Errorf("%w: متغیر مجاز: {event}، {center}، {date}", Invalid)
		}
	}
	return nil
}
func contains(v []string, s string) bool {
	for _, a := range v {
		if a == s {
			return true
		}
	}
	return false
}
func render(s, title, center string, at time.Time) string {
	return strings.NewReplacer("{event}", title, "{center}", center, "{date}", at.Format("2006-01-02 15:04")).Replace(s)
}

// nextAllowed uses the center's wall clock, including overnight quiet hours.
func nextAllowed(at time.Time, c Config) time.Time {
	for n := 0; n < 8*24*60; n++ {
		minute := at.Hour()*60 + at.Minute()
		quiet := c.QuietStart != c.QuietEnd && ((c.QuietStart < c.QuietEnd && minute >= c.QuietStart && minute < c.QuietEnd) || (c.QuietStart > c.QuietEnd && (minute >= c.QuietStart || minute < c.QuietEnd)))
		day := false
		for _, d := range c.Weekdays {
			if d == int(at.Weekday()) {
				day = true
			}
		}
		if day && !quiet {
			return at
		}
		at = at.Truncate(time.Minute).Add(time.Minute)
	}
	return at
}
