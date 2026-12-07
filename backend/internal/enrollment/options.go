package enrollment

import (
	"context"
)

func (s Postgres) Options(ctx context.Context, h []byte, c string, q Query) (Page[Choice], error) {
	out := Page[Choice]{Items: []Choice{}, Page: q.Page, PageSize: 20}
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	if _, e = readActor(ctx, tx, h, c); e != nil {
		return out, e
	}
	filter := ` FROM accounts a JOIN memberships m ON m.account_id=a.id WHERE m.center=$1 AND m.active AND m.deleted_at IS NULL AND m.role='student' AND ($2='' OR strpos(translate(a.display_name||' '||a.username||' '||coalesce(a.mobile,''),'يك','یک'),$2)>0)`
	columns := "a.username,a.display_name,a.username,true,'',''"
	order := "a.display_name,a.username"
	args := []any{c, q.Search}
	if q.Kind == "tracks" || q.Kind == "grades" {
		filter = " FROM education_catalog k WHERE k.center=$1 AND k.deleted_at IS NULL AND k.kind=$3 AND ($2='' OR strpos(translate(k.title||' '||k.code,'يك','یک'),$2)>0)"
		kind := "track"
		if q.Kind == "grades" {
			kind = "grade"
		}
		args = append(args, kind)
		columns = "k.id,k.title,k.code,k.active,'',''"
		order = "k.title,k.id"
	} else if q.Kind != "students" {
		p, e := load(ctx, tx, c, q.ProfileID, false)
		if e != nil {
			return out, e
		}
		args = append(args, p.YearID, p.TrackID, p.GradeID)
		filter = ` FROM education_classes k WHERE k.center=$1 AND k.deleted_at IS NULL AND k.active AND k.year_id::text=$3 AND k.track_id::text=$4 AND k.grade_id::text=$5 AND ($2='' OR strpos(translate(k.title||' '||k.code,'يك','یک'),$2)>0)`
		columns = "k.id,k.title,'ظرفیت مصوب '||k.capacity::text,true,'',''"
		order = "k.title,k.id"
		if q.Kind == "offerings" {
			filter = ` FROM education_offerings o JOIN education_classes k ON k.center=o.center AND k.id=o.class_id JOIN education_periods p ON p.center=o.center AND p.id=o.period_id WHERE o.center=$1 AND o.deleted_at IS NULL AND o.active AND k.deleted_at IS NULL AND k.active AND p.deleted_at IS NULL AND o.year_id::text=$3 AND k.track_id::text=$4 AND k.grade_id::text=$5 AND EXISTS(SELECT FROM student_class_memberships m WHERE m.center=o.center AND m.enrollment_id::text=$6 AND m.class_id=o.class_id AND m.deleted_at IS NULL AND m.starts_on<=p.ends_on AND m.ends_on>=p.starts_on AND ($7='' OR m.id::text=$7)) AND ($2='' OR strpos(translate(o.title||' '||k.title,'يك','یک'),$2)>0)`
			columns = "o.id,o.title,k.title||' · '||p.title||' · ظرفیت مصوب '||o.capacity::text,true,p.starts_on::text,p.ends_on::text"
			order = "o.title,o.id"
			args = append(args, p.ID, q.MembershipID)
		}
	}
	if e = tx.QueryRowContext(ctx, "SELECT count(*)"+filter, args...).Scan(&out.Total); e != nil {
		return out, e
	}
	args = append(args, (q.Page-1)*20)
	offset := "$3"
	if q.Kind == "tracks" || q.Kind == "grades" {
		offset = "$4"
	}
	if q.Kind == "classes" {
		offset = "$6"
	}
	if q.Kind == "offerings" {
		offset = "$8"
	}
	rows, e := tx.QueryContext(ctx, "SELECT "+columns+filter+" ORDER BY "+order+" LIMIT 20 OFFSET "+offset, args...)
	if e != nil {
		return out, e
	}
	defer rows.Close()
	for rows.Next() {
		var v Choice
		if e = rows.Scan(&v.ID, &v.Title, &v.Detail, &v.Active, &v.StartsOn, &v.EndsOn); e != nil {
			return out, e
		}
		out.Items = append(out.Items, v)
	}
	return out, rows.Err()
}

type Year struct {
	ID       string `json:"id"`
	Title    string `json:"title"`
	StartsOn string `json:"startsOn"`
	EndsOn   string `json:"endsOn"`
	Active   bool   `json:"active"`
}

func (s Postgres) Years(ctx context.Context, h []byte, c string, q Query) (Page[Year], error) {
	q = normalized(q)
	out := Page[Year]{Items: []Year{}, Page: q.Page, PageSize: 20}
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	if _, e = readActor(ctx, tx, h, c); e != nil {
		return out, e
	}
	filter := ` FROM education_years WHERE center=$1 AND deleted_at IS NULL AND ($2='' OR strpos(translate(title,'يك','یک'),$2)>0) AND ($3='' OR id::text=$3)`
	if e = tx.QueryRowContext(ctx, "SELECT count(*)"+filter, c, q.Search, q.ProfileID).Scan(&out.Total); e != nil {
		return out, e
	}
	rows, e := tx.QueryContext(ctx, "SELECT id,title,starts_on::text,ends_on::text,active"+filter+" ORDER BY starts_on DESC,id LIMIT 20 OFFSET $4", c, q.Search, q.ProfileID, (q.Page-1)*20)
	if e != nil {
		return out, e
	}
	defer rows.Close()
	for rows.Next() {
		var y Year
		if e = rows.Scan(&y.ID, &y.Title, &y.StartsOn, &y.EndsOn, &y.Active); e != nil {
			return out, e
		}
		out.Items = append(out.Items, y)
	}
	return out, rows.Err()
}
