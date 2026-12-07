package weekly

import (
	"arezo/internal/sessions"
	"context"
	"strings"
	"time"
	"unicode/utf8"
)

type SessionChange struct {
	ID            string `json:"id"`
	SourceID      string `json:"sourceId"`
	ReplacementID string `json:"replacementId"`
	PublicationID string `json:"publicationId"`
	Action        string `json:"action"`
	Reason        string `json:"reason"`
	Actor         string `json:"actor"`
	CreatedAt     string `json:"createdAt"`
}
type ChangeSource struct {
	PublishedSession
	SpaceID            string `json:"spaceId"`
	AttendanceRevision int    `json:"attendanceRevision"`
	AttendanceState    string `json:"attendanceState"`
	Outcome            string `json:"outcome"`
	Timezone           string `json:"timezone"`
	Today              string `json:"today"`
	CanCancel          bool   `json:"canCancel"`
	CanReschedule      bool   `json:"canReschedule"`
	CanMakeup          bool   `json:"canMakeup"`
	CanManage          bool   `json:"canManage"`
	ParentID           string `json:"parentId"`
	ReplacementID      string `json:"replacementId"`
}
type ChangeDetail struct {
	Source ChangeSource        `json:"source"`
	Events Page[SessionChange] `json:"events"`
}
type ChangeInput struct {
	Action             string `json:"action"`
	ExpectedState      string `json:"expectedState"`
	AttendanceRevision int    `json:"attendanceRevision"`
	Date               string `json:"date"`
	StartMinute        int    `json:"startMinute"`
	SpaceID            string `json:"spaceId"`
}
type ChangeCommand struct {
	ChangeInput
	RequestID string `json:"requestId"`
	Reason    string `json:"reason"`
}
type ChangeRepository interface {
	ChangeDetail(context.Context, []byte, string, string, int) (ChangeDetail, error)
	ChangeCheck(context.Context, []byte, string, string, ChangeInput) (sessions.Report, error)
	ChangeApply(context.Context, []byte, string, string, ChangeCommand) (SessionChange, error)
	ChangeSpaces(context.Context, []byte, string, string, string, int) (Page[sessions.Choice], error)
}
type ChangeService struct{ Repository ChangeRepository }

func validChange(id string, v ChangeInput) bool {
	if !uuid.MatchString(id) || v.AttendanceRevision < 0 || (v.ExpectedState != "scheduled" && v.ExpectedState != "cancelled") {
		return false
	}
	if v.Action == "cancel" {
		return true
	}
	if v.Action != "reschedule" && v.Action != "makeup" {
		return false
	}
	_, e := time.Parse("2006-01-02", v.Date)
	return e == nil && v.StartMinute >= 0 && v.StartMinute < 1440 && uuid.MatchString(v.SpaceID)
}
func (s ChangeService) Detail(ctx context.Context, h []byte, c, id string, p int) (ChangeDetail, error) {
	if !uuid.MatchString(id) {
		return ChangeDetail{}, Invalid
	}
	return s.Repository.ChangeDetail(ctx, h, c, id, normalize(Query{Page: p}).Page)
}
func (s ChangeService) Check(ctx context.Context, h []byte, c, id string, v ChangeInput) (sessions.Report, error) {
	if !validChange(id, v) {
		return sessions.Report{}, Invalid
	}
	return s.Repository.ChangeCheck(ctx, h, c, id, v)
}
func (s ChangeService) Apply(ctx context.Context, h []byte, c, id string, v ChangeCommand) (SessionChange, error) {
	v.Reason = strings.TrimSpace(v.Reason)
	if !validChange(id, v.ChangeInput) || !uuid.MatchString(v.RequestID) || v.Reason == "" || utf8.RuneCountInString(v.Reason) > 1000 {
		return SessionChange{}, Invalid
	}
	return s.Repository.ChangeApply(ctx, h, c, id, v)
}
func (s ChangeService) Spaces(ctx context.Context, h []byte, c, id, q string, p int) (Page[sessions.Choice], error) {
	if !uuid.MatchString(id) || utf8.RuneCountInString(q) > 100 {
		return Page[sessions.Choice]{}, Invalid
	}
	return s.Repository.ChangeSpaces(ctx, h, c, id, strings.TrimSpace(q), normalize(Query{Page: p}).Page)
}
