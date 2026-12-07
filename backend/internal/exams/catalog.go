package exams

import (
	"arezo/internal/access"
	"context"
	"database/sql"
	"errors"
	"strings"
)

func (s Postgres) AudienceOptions(ctx context.Context, h []byte, center, q string) (Options, error) {
	result := Options{Groups: []Option{}, Users: []Option{}}
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return result, e
	}
	defer tx.Rollback()
	if _, e = staff(ctx, tx, h, center); e != nil {
		return result, e
	}
	if e = tx.QueryRowContext(ctx, "SELECT timezone FROM centers WHERE slug=$1", center).Scan(&result.Timezone); e != nil {
		return result, e
	}
	rows, e := tx.QueryContext(ctx, "SELECT id,title FROM candidate_groups WHERE deleted_at IS NULL AND center=$1 ORDER BY title,id LIMIT 200", center)
	if e != nil {
		return result, e
	}
	for rows.Next() {
		var o Option
		if e = rows.Scan(&o.ID, &o.Title); e != nil {
			rows.Close()
			return result, e
		}
		result.Groups = append(result.Groups, o)
	}
	if e = rows.Err(); e != nil {
		rows.Close()
		return result, e
	}
	rows.Close()
	q = strings.NewReplacer("ي", "ی", "ك", "ک").Replace(q)
	rows, e = tx.QueryContext(ctx, `SELECT a.username,a.display_name FROM accounts a JOIN memberships m ON m.account_id=a.id WHERE m.center=$1 AND m.deleted_at IS NULL AND m.active AND m.role='student' AND ($2='' OR strpos(translate(a.display_name||' '||a.username,'يك','یک'),$2)>0) ORDER BY a.display_name,a.id LIMIT 50`, center, q)
	if e != nil {
		return result, e
	}
	defer rows.Close()
	for rows.Next() {
		var o Option
		if e = rows.Scan(&o.ID, &o.Title); e != nil {
			return result, e
		}
		result.Users = append(result.Users, o)
	}
	return result, rows.Err()
}
func (s Postgres) List(ctx context.Context, h []byte, center, q string, page int) (List, error) {
	result := List{Items: []Summary{}, Page: page, PageSize: 10}
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return result, e
	}
	defer tx.Rollback()
	_, e = staff(ctx, tx, h, center)
	isStaff := e == nil
	if e != nil && !errors.Is(e, access.Denied) {
		return result, e
	}
	var account int64
	if !isStaff {
		e = tx.QueryRowContext(ctx, `SELECT s.account_id FROM sessions s JOIN memberships m USING(account_id,center) WHERE token_hash=$1 AND s.center=$2 AND expires_at>now() AND active AND role='student' FOR SHARE OF m`, h, center).Scan(&account)
		if errors.Is(e, sql.ErrNoRows) {
			return result, access.Denied
		}
		if e != nil {
			return result, e
		}
	}
	const filter = ` FROM exams e JOIN centers c ON c.slug=e.center WHERE e.deleted_at IS NULL AND e.center=$1
 AND ($2='' OR strpos(translate(e.content->>'title','يك','یک'),$2)>0)
 AND ($3 OR (e.published_at IS NOT NULL AND EXISTS(
 SELECT FROM memberships m JOIN accounts a ON a.id=m.account_id WHERE m.account_id=$4 AND m.center=e.center AND m.active AND m.role='student'
 AND (NOT c.candidate_groups_enabled OR EXISTS(SELECT FROM member_feature_decisions d WHERE d.center=m.center AND d.account_id=m.account_id AND d.code='exam.participate' AND d.reason IN('group','individual-allow')))
 AND EXISTS(SELECT FROM exam_audience_members(e.center,e.content) eligible WHERE eligible.account_id=m.account_id)
 )))`
	if e = tx.QueryRowContext(ctx, "SELECT count(*)"+filter, center, q, isStaff, account).Scan(&result.Total); e != nil {
		return result, e
	}
	rows, e := tx.QueryContext(ctx, `SELECT e.id,e.content->>'title',e.published_at IS NOT NULL,(e.content->>'minutes')::int,jsonb_array_length(e.content->'questions')`+filter+" ORDER BY e.created_at DESC,e.id LIMIT 10 OFFSET $5", center, q, isStaff, account, (page-1)*10)
	if e != nil {
		return result, e
	}
	defer rows.Close()
	for rows.Next() {
		var item Summary
		if e = rows.Scan(&item.ID, &item.Title, &item.Published, &item.Minutes, &item.Count); e != nil {
			return result, e
		}
		result.Items = append(result.Items, item)
	}
	return result, rows.Err()
}
