package exams

import (
	"context"
	"database/sql"
	"encoding/json"
	"github.com/lib/pq"
	"strings"
	"time"
)

type AudienceQuery struct {
	Kind, Year, Search, Selected string
	Page                         int
}
type AudienceChoice struct {
	ID     string `json:"id"`
	Title  string `json:"title"`
	Detail string `json:"detail"`
	Active bool   `json:"active"`
}
type AudiencePerson struct {
	Username string   `json:"username"`
	Name     string   `json:"name"`
	Sources  []string `json:"sources"`
}
type AudiencePage[T any] struct {
	Items    []T `json:"items"`
	Total    int `json:"total"`
	Page     int `json:"page"`
	PageSize int `json:"pageSize"`
}

func sourceShape(p Content) bool {
	if len(p.Users) > 1000 || len(p.Groups) > 100 || len(p.Classes) > 100 || len(p.Offerings) > 100 {
		return false
	}
	for _, ids := range [][]string{p.Groups, p.Classes, p.Offerings} {
		seen := map[string]bool{}
		for _, id := range ids {
			if !uuid.MatchString(id) || seen[id] {
				return false
			}
			seen[id] = true
		}
	}
	if len(p.Classes)+len(p.Offerings) > 0 && !uuid.MatchString(p.YearID) {
		return false
	}
	_, e := time.Parse("2006-01-02T15:04", p.OpensLocal)
	return e == nil
}
func validateAudience(ctx context.Context, tx *sql.Tx, c string, p Content) error {
	if !sourceShape(p) {
		return Invalid
	}
	if len(p.Classes)+len(p.Offerings) > 0 {
		var yes bool
		e := tx.QueryRowContext(ctx, `SELECT active AND deleted_at IS NULL AND $3::date BETWEEN starts_on AND ends_on FROM education_years WHERE center=$1 AND id::text=$2 FOR SHARE`, c, p.YearID, p.OpensLocal[:10]).Scan(&yes)
		if e == sql.ErrNoRows || e == nil && !yes {
			return Invalid
		}
		if e != nil {
			return e
		}
	}
	queries := []struct {
		ids []string
		sql string
	}{
		{p.Users, `SELECT a.username FROM accounts a JOIN memberships m ON m.account_id=a.id JOIN roles r ON r.code=m.role WHERE m.center=$1 AND a.username=ANY($2::text[]) AND m.active AND m.deleted_at IS NULL AND m.role='student' AND r.deleted_at IS NULL FOR SHARE OF m`},
		{p.Groups, `SELECT id::text FROM candidate_groups WHERE center=$1 AND id::text=ANY($2::text[]) AND deleted_at IS NULL FOR SHARE`},
		{p.Classes, `SELECT id::text FROM education_classes WHERE center=$1 AND id::text=ANY($2::text[]) AND year_id::text=$3 AND active AND deleted_at IS NULL FOR SHARE`},
		{p.Offerings, `SELECT o.id::text FROM education_offerings o JOIN education_classes k ON k.center=o.center AND k.id=o.class_id JOIN education_periods p ON p.center=o.center AND p.id=o.period_id WHERE o.center=$1 AND o.id::text=ANY($2::text[]) AND o.year_id::text=$3 AND o.active AND o.deleted_at IS NULL AND k.active AND k.deleted_at IS NULL AND p.deleted_at IS NULL AND $4::date BETWEEN p.starts_on AND p.ends_on FOR SHARE OF o,k,p`},
	}
	for i, q := range queries {
		if len(q.ids) == 0 {
			continue
		}
		args := []any{c, pq.Array(q.ids)}
		if i >= 2 {
			args = append(args, p.YearID)
		}
		if i == 3 {
			args = append(args, p.OpensLocal[:10])
		}
		rows, e := tx.QueryContext(ctx, q.sql, args...)
		if e != nil {
			return e
		}
		n := 0
		for rows.Next() {
			n++
		}
		e = rows.Err()
		rows.Close()
		if e != nil {
			return e
		}
		if n != len(q.ids) {
			return Invalid
		}
	}
	return nil
}
func pageNumber(p int) int {
	if p < 1 {
		return 1
	}
	if p > 100000 {
		return 100000
	}
	return p
}
func (s Service) AudienceSources(ctx context.Context, h []byte, c string, q AudienceQuery) (AudiencePage[AudienceChoice], error) {
	q.Page = pageNumber(q.Page)
	q.Search = strings.NewReplacer("ي", "ی", "ك", "ک").Replace(strings.TrimSpace(q.Search))
	if len(q.Search) > 200 || len(q.Selected) > 50000 {
		return AudiencePage[AudienceChoice]{}, Invalid
	}
	return s.Repository.AudienceSources(ctx, h, c, q)
}
func (s Service) AudiencePreview(ctx context.Context, h []byte, c string, p Content, q AudienceQuery) (AudiencePage[AudiencePerson], error) {
	if !sourceShape(p) {
		return AudiencePage[AudiencePerson]{}, Invalid
	}
	q.Page = pageNumber(q.Page)
	q.Search = strings.NewReplacer("ي", "ی", "ك", "ک").Replace(strings.TrimSpace(q.Search))
	if len(q.Search) > 200 {
		return AudiencePage[AudiencePerson]{}, Invalid
	}
	return s.Repository.AudiencePreview(ctx, h, c, p, q)
}
func (s Postgres) AudienceSources(ctx context.Context, h []byte, c string, q AudienceQuery) (AudiencePage[AudienceChoice], error) {
	out := AudiencePage[AudienceChoice]{Items: []AudienceChoice{}, Page: q.Page, PageSize: 20}
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	if _, e = staff(ctx, tx, h, c); e != nil {
		return out, e
	}
	var source string
	switch q.Kind {
	case "years":
		source = `SELECT id::text id,title,starts_on::text||' — '||ends_on::text detail,active AND deleted_at IS NULL active FROM education_years WHERE center=$1`
	case "classes":
		source = `SELECT k.id::text id,k.title,t.title||' · '||g.title detail,k.active AND k.deleted_at IS NULL AND y.active AND y.deleted_at IS NULL active FROM education_classes k JOIN education_catalog t ON t.center=k.center AND t.id=k.track_id JOIN education_catalog g ON g.center=k.center AND g.id=k.grade_id JOIN education_years y ON y.center=k.center AND y.id=k.year_id WHERE k.center=$1 AND k.year_id::text=$2`
	case "offerings":
		source = `SELECT o.id::text id,o.title,k.title||' · '||p.title detail,o.active AND o.deleted_at IS NULL AND k.active AND k.deleted_at IS NULL AND y.active AND y.deleted_at IS NULL AND p.deleted_at IS NULL active FROM education_offerings o JOIN education_classes k ON k.center=o.center AND k.id=o.class_id JOIN education_periods p ON p.center=o.center AND p.id=o.period_id JOIN education_years y ON y.center=o.center AND y.id=o.year_id WHERE o.center=$1 AND o.year_id::text=$2`
	case "users":
		source = `SELECT a.username id,a.display_name title,a.username detail,m.active AND m.deleted_at IS NULL AND m.role='student' AND r.deleted_at IS NULL active FROM accounts a JOIN memberships m ON m.account_id=a.id JOIN roles r ON r.code=m.role WHERE m.center=$1`
	case "groups":
		source = `SELECT id::text id,title,'گروه داوطلبان'::text detail,deleted_at IS NULL active FROM candidate_groups WHERE center=$1`
	default:
		return out, Invalid
	}
	// Keep all parameter positions typed, including kinds that do not filter by year.
	filter := ` FROM (` + source + `) x WHERE ($2::text IS NOT NULL) AND (($4='' AND active AND ($3='' OR strpos(translate(title||' '||detail,'يك','یک'),$3)>0)) OR ($4<>'' AND id=ANY(string_to_array($4,','))))`
	args := []any{c, q.Year, q.Search, q.Selected}
	if e = tx.QueryRowContext(ctx, "SELECT count(*)"+filter, args...).Scan(&out.Total); e != nil {
		return out, e
	}
	args = append(args, (q.Page-1)*20)
	rows, e := tx.QueryContext(ctx, "SELECT id,title,detail,active"+filter+" ORDER BY title,id LIMIT 20 OFFSET $5", args...)
	if e != nil {
		return out, e
	}
	defer rows.Close()
	for rows.Next() {
		var v AudienceChoice
		if e = rows.Scan(&v.ID, &v.Title, &v.Detail, &v.Active); e != nil {
			return out, e
		}
		out.Items = append(out.Items, v)
	}
	return out, rows.Err()
}
func (s Postgres) AudiencePreview(ctx context.Context, h []byte, c string, p Content, q AudienceQuery) (AudiencePage[AudiencePerson], error) {
	out := AudiencePage[AudiencePerson]{Items: []AudiencePerson{}, Page: q.Page, PageSize: 20}
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	if _, e = staff(ctx, tx, h, c); e != nil {
		return out, e
	}
	if e = validateAudience(ctx, tx, c, p); e != nil {
		return out, e
	}
	return audiencePage(ctx, tx, c, p, q)
}
func audiencePage(ctx context.Context, tx *sql.Tx, c string, p Content, q AudienceQuery) (AudiencePage[AudiencePerson], error) {
	out := AudiencePage[AudiencePerson]{Items: []AudiencePerson{}, Page: q.Page, PageSize: 20}
	var e error
	raw, _ := json.Marshal(p)
	filter := ` FROM exam_audience_members($1,$2::jsonb) WHERE ($3='' OR strpos(translate(display_name||' '||username,'يك','یک'),$3)>0)`
	if e = tx.QueryRowContext(ctx, "SELECT count(*)"+filter, c, string(raw), q.Search).Scan(&out.Total); e != nil {
		return out, e
	}
	rows, e := tx.QueryContext(ctx, "SELECT username,display_name,sources"+filter+" ORDER BY display_name,username LIMIT 20 OFFSET $4", c, string(raw), q.Search, (q.Page-1)*20)
	if e != nil {
		return out, e
	}
	defer rows.Close()
	for rows.Next() {
		var v AudiencePerson
		if e = rows.Scan(&v.Username, &v.Name, pq.Array(&v.Sources)); e != nil {
			return out, e
		}
		out.Items = append(out.Items, v)
	}
	return out, rows.Err()
}

func (s Service) ReadAudience(ctx context.Context, h []byte, c, id string, q AudienceQuery) (AudiencePage[AudiencePerson], error) {
	if !uuid.MatchString(id) {
		return AudiencePage[AudiencePerson]{}, Invalid
	}
	q.Page = pageNumber(q.Page)
	q.Search = strings.NewReplacer("ي", "ی", "ك", "ک").Replace(strings.TrimSpace(q.Search))
	return s.Repository.ReadAudience(ctx, h, c, id, q)
}
func (s Postgres) ReadAudience(ctx context.Context, h []byte, c, id string, q AudienceQuery) (AudiencePage[AudiencePerson], error) {
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return AudiencePage[AudiencePerson]{}, e
	}
	defer tx.Rollback()
	if _, e = staff(ctx, tx, h, c); e != nil {
		return AudiencePage[AudiencePerson]{}, e
	}
	p, _, e := readContent(ctx, tx, c, id, false)
	if e != nil {
		return AudiencePage[AudiencePerson]{}, e
	}
	return audiencePage(ctx, tx, c, p.Content, q)
}
