package sitecontent

import (
	"context"
	"crypto/sha256"
	"database/sql"
	_ "embed"
	"encoding/json"
	"errors"
	"fmt"
	"net/mail"
	"net/url"
	"regexp"
	"sort"
	"strings"
	"unicode/utf8"
)

//go:embed defaults.json
var defaults []byte

//go:embed academy-defaults.json
var academyDefaults []byte
var Denied = errors.New("access denied")
var Conflict = errors.New("revision conflict")
var Invalid = errors.New("invalid content")

type Work struct {
	Title       string `json:"title"`
	Category    string `json:"category"`
	Medium      string `json:"medium"`
	Description string `json:"description"`
	Image       string `json:"image"`
}
type Program struct {
	Title       string `json:"title"`
	Description string `json:"description"`
	Art         int    `json:"art"`
}
type Event struct {
	Title       string `json:"title"`
	Description string `json:"description"`
	Href        string `json:"href"`
}
type Text struct {
	Label   string `json:"label"`
	Value   string `json:"value"`
	Section string `json:"section"`
}
type Branding struct {
	Logo     string `json:"logo"`
	Identity string `json:"identity"`
}
type ContactInfo struct {
	Phone   string `json:"phone"`
	Email   string `json:"email"`
	Address string `json:"address"`
	Hours   string `json:"hours"`
}
type Slide struct {
	Title string `json:"title"`; Description string `json:"description"`; Media string `json:"media"`; Kind string `json:"kind"`; Href string `json:"href"`; Published bool `json:"published"`
}
type NewsItem struct {
	Title string `json:"title"`; Description string `json:"description"`; Image string `json:"image"`; Date string `json:"date"`; Href string `json:"href"`; Published bool `json:"published"`
}
type Notice struct {
	Title string `json:"title"`; Description string `json:"description"`; Date string `json:"date"`; Href string `json:"href"`; Published bool `json:"published"`
}
type Hero struct {
	Image string `json:"image"`
	Alt   string `json:"alt"`
}
type Content struct {
	County     string          `json:"county"`
	Contact    ContactInfo     `json:"contact"`
	Hero       Hero            `json:"hero"`
	Branding   Branding        `json:"branding"`
	Navigation [][]string      `json:"navigation"`
	Works      []Work          `json:"works"`
	Programs   []Program       `json:"programs"`
	Events     []Event         `json:"events"`
	Slides     []Slide         `json:"slides"`
	News       []NewsItem      `json:"news"`
	Notices    []Notice        `json:"notices"`
	Texts      map[string]Text `json:"texts"`
}
type Document struct {
	Revision int64   `json:"revision"`
	Content  Content `json:"content"`
}
type Service struct {
	DB     *sql.DB
	Center string
}

func (s Service) center() string {
	if s.Center == "" {
		return "school"
	}
	return s.Center
}
func validCenter(c string) bool { return c == "school" || c == "academy" }
func defaultsFor(c string) []byte {
	if c == "academy" {
		return academyDefaults
	}
	return defaults
}

func (s Service) Initialize(ctx context.Context) error {
	if _, e := s.DB.ExecContext(ctx, "INSERT INTO site_content(singleton,draft,published) VALUES(true,$1,$1) ON CONFLICT DO NOTHING", string(defaults)); e != nil {
		return e
	}
	_, e := s.DB.ExecContext(ctx, "INSERT INTO site_center_content(center,draft,published) VALUES('academy',$1,$1) ON CONFLICT DO NOTHING", string(academyDefaults))
	return e
}
func (s Service) Read(ctx context.Context, token string, draft bool) (Document, error) {
	var d Document
	if !validCenter(s.center()) {
		return d, Invalid
	}
	var raw []byte
	// Published content is one atomic SELECT. Only draft authorization needs a
	// transaction and its membership lock; public visits avoid BEGIN/ROLLBACK.
	var reader interface {
		QueryRowContext(context.Context, string, ...any) *sql.Row
	} = s.DB
	column := "published"
	if draft {
		tx, e := s.DB.BeginTx(ctx, nil)
		if e != nil {
			return d, e
		}
		defer tx.Rollback()
		if _, e = authorizeCenter(ctx, tx, token, "site.edit", s.center()); e != nil {
			return d, e
		}
		reader = tx
		column = "draft"
	}
	var e error
	if s.center() == "school" {
		e = reader.QueryRowContext(ctx, "SELECT revision,"+column+" FROM site_content").Scan(&d.Revision, &raw)
	} else {
		e = reader.QueryRowContext(ctx, "SELECT revision,"+column+" FROM site_center_content WHERE center=$1", s.center()).Scan(&d.Revision, &raw)
	}
	if e != nil {
		return d, e
	}
	json.Unmarshal(defaultsFor(s.center()), &d.Content)
	e = json.Unmarshal(raw, &d.Content)
	return d, e
}
func authorize(ctx context.Context, tx *sql.Tx, token, permission string) (string, error) {
	return authorizeCenter(ctx, tx, token, permission, "school")
}
func authorizeCenter(ctx context.Context, tx *sql.Tx, token, permission, center string) (string, error) {
	if !validCenter(center) {
		return "", Denied
	}
	hash := sha256.Sum256([]byte(token))
	var actor string
	e := tx.QueryRowContext(ctx, `SELECT a.username FROM sessions s JOIN memberships m USING(account_id,center) JOIN accounts a ON a.id=m.account_id WHERE s.token_hash=$1 AND s.expires_at>now() AND m.active AND m.deleted_at IS NULL AND m.center=$3 AND EXISTS(SELECT FROM effective_permissions ep WHERE ep.account_id=m.account_id AND ep.center=m.center AND ep.code=$2) FOR SHARE OF m`, hash[:], permission, center).Scan(&actor)
	if e == sql.ErrNoRows {
		return "", Denied
	}
	return actor, e
}
func validPath(path string) bool {
	return strings.HasPrefix(path, "/") && !strings.HasPrefix(path, "//") && !strings.ContainsAny(path, "\\\r\n")
}
func validImage(path string) bool {
	if validPath(path) {
		return true
	}
	u, e := url.Parse(path)
	return e == nil && u.Scheme == "https" && u.Host != ""
}
func validate(c Content) error {
	if !validImage(c.Branding.Logo) || !validImage(c.Branding.Identity) || (c.Hero.Image != "" && !validImage(c.Hero.Image)) || utf8.RuneCountInString(c.Hero.Alt) > 500 || utf8.RuneCountInString(c.Contact.Phone) > 80 || utf8.RuneCountInString(c.Contact.Address) > 1000 || utf8.RuneCountInString(c.Contact.Hours) > 300 || utf8.RuneCountInString(c.County) > 120 {
		return Invalid
	}
	if c.Contact.Email != "" {
		a, e := mail.ParseAddress(c.Contact.Email)
		if e != nil || a.Address != c.Contact.Email || len(c.Contact.Email) > 254 {
			return Invalid
		}
	}
	var initial Content
	json.Unmarshal(defaults, &initial)
	if len(c.Works) < 1 || len(c.Works) > 100 || len(c.Programs) > 100 || len(c.Events) > 100 || len(c.Navigation) > 15 {
		return Invalid
	}
	for k := range initial.Texts {
		t, ok := c.Texts[k]
		if !ok || len(t.Value) > 10000 {
			return Invalid
		}
	}
	for _, n := range c.Navigation {
		if len(n) != 2 || !validPath(n[0]) || strings.TrimSpace(n[1]) == "" {
			return Invalid
		}
	}
	for _, w := range c.Works {
		if strings.TrimSpace(w.Title) == "" || len(w.Title) > 500 || len(w.Description) > 10000 {
			return Invalid
		}
		if !validPath(w.Image) {
			u, e := url.Parse(w.Image)
			if e != nil || u.Scheme != "https" || u.Host == "" {
				return Invalid
			}
		}
	}
	for _, p := range c.Programs {
		if p.Title == "" || p.Art < 0 || p.Art >= len(c.Works) {
			return Invalid
		}
	}
	if len(c.Slides) > 30 || len(c.News) > 100 || len(c.Notices) > 100 {
		return Invalid
	}
	for _, sl := range c.Slides {
		if strings.TrimSpace(sl.Title) == "" || len(sl.Title) > 500 || len(sl.Description) > 2000 || (sl.Kind != "image" && sl.Kind != "video") || !validImage(sl.Media) || (sl.Href != "" && !validPath(sl.Href)) {
			return Invalid
		}
	}
	for _, n := range c.News {
		if strings.TrimSpace(n.Title) == "" || len(n.Title) > 500 || len(n.Description) > 10000 || len(n.Date) > 40 || (n.Image != "" && !validImage(n.Image)) || (n.Href != "" && !validPath(n.Href)) {
			return Invalid
		}
	}
	for _, n := range c.Notices {
		if strings.TrimSpace(n.Title) == "" || len(n.Title) > 500 || len(n.Description) > 2000 || len(n.Date) > 40 || (n.Href != "" && !validPath(n.Href)) {
			return Invalid
		}
	}
	for _, e := range c.Events {
		if e.Title == "" || !validPath(e.Href) {
			return Invalid
		}
	}
	return nil
}
func (s Service) Save(ctx context.Context, token string, d Document, publish bool) error {
	if !validCenter(s.center()) {
		return Invalid
	}
	if e := validate(d.Content); e != nil {
		return e
	}
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return e
	}
	defer tx.Rollback()
	permission := "site.edit"
	if publish {
		permission = "site.publish"
	}
	actor, e := authorizeCenter(ctx, tx, token, permission, s.center())
	if e != nil {
		return e
	}
	var revision int64
	if s.center() == "school" {
		e = tx.QueryRowContext(ctx, "SELECT revision FROM site_content FOR UPDATE").Scan(&revision)
	} else {
		e = tx.QueryRowContext(ctx, "SELECT revision FROM site_center_content WHERE center=$1 FOR UPDATE", s.center()).Scan(&revision)
	}
	if e != nil {
		return e
	}
	if revision != d.Revision {
		return Conflict
	}
	raw, e := json.Marshal(d.Content)
	if e != nil {
		return e
	}
	if e = validateMediaReferencesForCenter(ctx, tx, raw, s.center()); e != nil {
		return e
	}
	action := "draft"
	if publish {
		action = "publish"
	}
	// A publication always requires edit permission as it carries content.
	if publish {
		if _, e = authorizeCenter(ctx, tx, token, "site.edit", s.center()); e != nil {
			return e
		}
	}
	if s.center() == "school" {
		_, e = tx.ExecContext(ctx, "UPDATE site_content SET draft=$1,published=CASE WHEN $2 THEN $1::jsonb ELSE published END,revision=revision+1", string(raw), publish)
	} else {
		_, e = tx.ExecContext(ctx, "UPDATE site_center_content SET draft=$1,published=CASE WHEN $2 THEN $1::jsonb ELSE published END,revision=revision+1 WHERE center=$3", string(raw), publish, s.center())
	}
	if e != nil {
		return e
	}
	if s.center() == "school" {
		_, e = tx.ExecContext(ctx, "INSERT INTO site_content_history(revision,actor,action,payload) VALUES($1,$2,$3,$4)", revision+1, actor, action, string(raw))
	} else {
		_, e = tx.ExecContext(ctx, "INSERT INTO site_center_content_history(center,revision,actor,action,payload) VALUES($1,$2,$3,$4,$5)", s.center(), revision+1, actor, action, string(raw))
	}
	if e != nil {
		return fmt.Errorf("content history: %w", e)
	}
	return tx.Commit()
}

// Lock referenced uploads until the content transaction commits, so deletion
// cannot race publication or accept a previously deleted URL.
var mediaReference = regexp.MustCompile(`/api/site/media/([0-9a-fA-F-]{36})`)

func validateMediaReferences(ctx context.Context, tx *sql.Tx, raw []byte) error {
	return validateMediaReferencesForCenter(ctx, tx, raw, "school")
}
func validateMediaReferencesForCenter(ctx context.Context, tx *sql.Tx, raw []byte, center string) error {
	seen := map[string]bool{}
	ids := []string{}
	for _, m := range mediaReference.FindAllSubmatch(raw, -1) {
		id := string(m[1])
		if !seen[id] {
			seen[id] = true
			ids = append(ids, id)
		}
	}
	sort.Strings(ids)
	for _, id := range ids {
		var found string
		if e := tx.QueryRowContext(ctx, "SELECT id FROM site_media WHERE id::text=$1 AND center=$2 AND deleted_at IS NULL FOR SHARE", id, center).Scan(&found); e != nil {
			if errors.Is(e, sql.ErrNoRows) {
				return Invalid
			}
			return e
		}
	}
	return nil
}
