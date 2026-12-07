package weekly

import (
	"context"
	"strings"
	"time"
)

type PublishCommand struct {
	RequestID string `json:"requestId"`
	Token     string `json:"token"`
	Reason    string `json:"reason"`
}
type WithdrawCommand struct {
	RequestID        string `json:"requestId"`
	ExpectedRevision int    `json:"expectedRevision"`
	Reason           string `json:"reason"`
}
type PublicationIssue struct {
	Date    string `json:"date"`
	Title   string `json:"title"`
	Message string `json:"message"`
}
type PublicationPreparation struct {
	Token           string             `json:"token"`
	ExpiresAt       string             `json:"expiresAt"`
	PlanRevision    int                `json:"planRevision"`
	Sessions        int                `json:"sessions"`
	Skipped         int                `json:"skipped"`
	TeachingMinutes int                `json:"teachingMinutes"`
	BlockerCount    int                `json:"blockerCount"`
	Issues          []PublicationIssue `json:"issues"`
}
type Publication struct {
	ID           string `json:"id"`
	PlanID       string `json:"planId"`
	Title        string `json:"title"`
	Revision     int    `json:"revision"`
	PlanRevision int    `json:"planRevision"`
	StartsOn     string `json:"startsOn"`
	EndsOn       string `json:"endsOn"`
	Timezone     string `json:"timezone"`
	Status       string `json:"status"`
	PublishedAt  string `json:"publishedAt"`
	Sessions     int    `json:"sessions"`
	Cancelled    int    `json:"cancelled"`
}
type PublishedSession struct {
	ChangeKind      string     `json:"changeKind"`
	ID              string     `json:"id"`
	PublicationID   string     `json:"publicationId"`
	Date            string     `json:"date"`
	StartMinute     int        `json:"startMinute"`
	EndMinute       int        `json:"endMinute"`
	TeachingMinutes int        `json:"teachingMinutes"`
	State           string     `json:"state"`
	Snapshot        Occurrence `json:"snapshot"`
}
type PublicationEvent struct {
	ID        int64  `json:"id"`
	Actor     string `json:"actor"`
	Action    string `json:"action"`
	Reason    string `json:"reason"`
	CreatedAt string `json:"createdAt"`
}
type PublicationDetail struct {
	Publication Publication            `json:"publication"`
	Sessions    Page[PublishedSession] `json:"sessions"`
	Events      []PublicationEvent     `json:"events"`
}
type PublicationContext struct {
	Today    string `json:"today"`
	Timezone string `json:"timezone"`
}
type PublicationRepository interface {
	Print(context.Context, []byte, string, string) (PrintDocument, error)
	PublicationContext(context.Context, []byte, string) (PublicationContext, error)
	Prepare(context.Context, []byte, string, string, PreviewQuery) (PublicationPreparation, error)
	Publish(context.Context, []byte, string, PublishCommand) (Publication, error)
	Withdraw(context.Context, []byte, string, string, WithdrawCommand) (Publication, error)
	Publications(context.Context, []byte, string, string, int) (Page[Publication], error)
	Published(context.Context, []byte, string, string, int) (PublicationDetail, error)
	Agenda(context.Context, []byte, string, string, string, int) (Page[PublishedSession], error)
}
type PublicationService struct{ Repository PublicationRepository }

func (s PublicationService) Prepare(ctx context.Context, h []byte, c, id string, q PreviewQuery) (PublicationPreparation, error) {
	start, e := time.Parse("2006-01-02", q.StartsOn)
	end, ee := time.Parse("2006-01-02", q.EndsOn)
	if e != nil || ee != nil || start.After(end) || end.Sub(start) > 365*24*time.Hour || !uuid.MatchString(id) || q.ExpectedRevision < 1 {
		return PublicationPreparation{}, Invalid
	}
	q.Page = 1
	return s.Repository.Prepare(ctx, h, c, id, q)
}
func (s PublicationService) Publish(ctx context.Context, h []byte, c string, cmd PublishCommand) (Publication, error) {
	cmd.Reason = strings.TrimSpace(cmd.Reason)
	if !uuid.MatchString(cmd.RequestID) || !uuid.MatchString(cmd.Token) || cmd.Reason == "" || len(cmd.Reason) > 3000 {
		return Publication{}, Invalid
	}
	return s.Repository.Publish(ctx, h, c, cmd)
}
func (s PublicationService) Withdraw(ctx context.Context, h []byte, c, id string, cmd WithdrawCommand) (Publication, error) {
	cmd.Reason = strings.TrimSpace(cmd.Reason)
	if !uuid.MatchString(id) || !uuid.MatchString(cmd.RequestID) || cmd.ExpectedRevision < 1 || cmd.Reason == "" || len(cmd.Reason) > 3000 {
		return Publication{}, Invalid
	}
	return s.Repository.Withdraw(ctx, h, c, id, cmd)
}
func (s PublicationService) Publications(ctx context.Context, h []byte, c, plan string, p int) (Page[Publication], error) {
	if !uuid.MatchString(plan) {
		return Page[Publication]{}, Invalid
	}
	return s.Repository.Publications(ctx, h, c, plan, normalize(Query{Page: p}).Page)
}
func (s PublicationService) Published(ctx context.Context, h []byte, c, id string, p int) (PublicationDetail, error) {
	if !uuid.MatchString(id) {
		return PublicationDetail{}, Invalid
	}
	return s.Repository.Published(ctx, h, c, id, normalize(Query{Page: p}).Page)
}
func (s PublicationService) Agenda(ctx context.Context, h []byte, c, start, end string, p int) (Page[PublishedSession], error) {
	a, e := time.Parse("2006-01-02", start)
	b, ee := time.Parse("2006-01-02", end)
	if e != nil || ee != nil || a.After(b) || b.Sub(a) > 93*24*time.Hour {
		return Page[PublishedSession]{}, Invalid
	}
	return s.Repository.Agenda(ctx, h, c, start, end, normalize(Query{Page: p}).Page)
}

func (s PublicationService) Context(ctx context.Context, h []byte, c string) (PublicationContext, error) {
	return s.Repository.PublicationContext(ctx, h, c)
}
