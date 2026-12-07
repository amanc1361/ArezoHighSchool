package education

import (
	"arezo/internal/access"
	"context"
	"database/sql"
)

func loadYear(ctx context.Context, tx *sql.Tx, c, id, lock string) (Year, error) {
	v := Year{Periods: []Period{}}
	e := tx.QueryRowContext(ctx, "SELECT id,title,starts_on::text,ends_on::text,unit_minutes,active,revision FROM education_years WHERE deleted_at IS NULL AND center=$1 AND id::text=$2 "+lock, c, id).Scan(&v.ID, &v.Title, &v.StartsOn, &v.EndsOn, &v.UnitMinutes, &v.Active, &v.Revision)
	if e != nil {
		return v, mapError(e)
	}
	rows, e := tx.QueryContext(ctx, "SELECT id,title,starts_on::text,ends_on::text FROM education_periods WHERE deleted_at IS NULL AND center=$1 AND year_id::text=$2 ORDER BY starts_on,id", c, id)
	if e != nil {
		return v, e
	}
	defer rows.Close()
	for rows.Next() {
		var p Period
		if e = rows.Scan(&p.ID, &p.Title, &p.StartsOn, &p.EndsOn); e != nil {
			return v, e
		}
		v.Periods = append(v.Periods, p)
	}
	return v, rows.Err()
}
func (p Postgres) Years(ctx context.Context, h []byte, c string, q Query) (Page[Year], error) {
	out := Page[Year]{Items: []Year{}, Page: q.Page, PageSize: 20}
	tx, e := p.DB.BeginTx(ctx, nil)
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	if _, e = readActor(ctx, tx, h, c); e != nil {
		return out, e
	}
	const filter = ` FROM education_years WHERE deleted_at IS NULL AND center=$1 AND ($2='' OR strpos(translate(title,'يك','یک'),$2)>0) AND ($3='' OR id::text=$3)`
	if e = tx.QueryRowContext(ctx, "SELECT count(*)"+filter, c, q.Search, q.ID).Scan(&out.Total); e != nil {
		return out, e
	}
	rows, e := tx.QueryContext(ctx, "SELECT id"+filter+" ORDER BY starts_on DESC,id LIMIT 20 OFFSET $4", c, q.Search, q.ID, (q.Page-1)*20)
	if e != nil {
		return out, e
	}
	var ids []string
	for rows.Next() {
		var id string
		if e = rows.Scan(&id); e != nil {
			rows.Close()
			return out, e
		}
		ids = append(ids, id)
	}
	e = rows.Err()
	rows.Close()
	if e != nil {
		return out, e
	}
	for _, id := range ids {
		v, e := loadYear(ctx, tx, c, id, "")
		if e != nil {
			return out, e
		}
		out.Items = append(out.Items, v)
	}
	return out, nil
}
func (p Postgres) SaveYear(ctx context.Context, h []byte, c, id string, cmd Command[Year]) (Year, error) {
	return command(ctx, p, h, c, cmd.RequestID, struct {
		ID      string
		Command Command[Year]
	}{id, cmd}, func(tx *sql.Tx, a access.Actor) (Year, string, int, error) {
		v := cmd.Value
		v.ID = id
		v.Revision = 1
		old := Year{}
		if id != "" {
			var e error
			old, e = loadYear(ctx, tx, c, id, "FOR UPDATE")
			if e != nil {
				return v, id, 0, e
			}
			if old.Revision != cmd.ExpectedRevision {
				return v, id, 0, Conflict
			}
			v.Revision = old.Revision + 1
			// Existing period identities must be retained for later enrollment/session references.
			for _, prior := range old.Periods {
				found := false
				for _, next := range v.Periods {
					if next.ID == prior.ID {
						found = true
					}
				}
				if !found {
					return v, id, 0, Conflict
				}
			}
			// Changing the unit after curriculum entry would reinterpret approved hours.
			if old.UnitMinutes != v.UnitMinutes {
				var used bool
				if e = tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT FROM education_curriculum WHERE deleted_at IS NULL AND center=$1 AND year_id::text=$2)", c, id).Scan(&used); e != nil {
					return v, id, 0, e
				}
				if used {
					return v, id, 0, Conflict
				}
			}
			_, e = tx.ExecContext(ctx, "UPDATE education_years SET title=$3,starts_on=$4,ends_on=$5,unit_minutes=$6,active=$7,revision=$8 WHERE center=$1 AND id::text=$2", c, id, v.Title, v.StartsOn, v.EndsOn, v.UnitMinutes, v.Active, v.Revision)
			if e != nil {
				return v, id, 0, e
			}
		} else {
			e := tx.QueryRowContext(ctx, "INSERT INTO education_years(center,title,starts_on,ends_on,unit_minutes,active) VALUES($1,$2,$3,$4,$5,$6) RETURNING id", c, v.Title, v.StartsOn, v.EndsOn, v.UnitMinutes, v.Active).Scan(&v.ID)
			if e != nil {
				return v, id, 0, e
			}
		}
		for i := range v.Periods {
			period := &v.Periods[i]
			if period.ID == "" {
				e := tx.QueryRowContext(ctx, "INSERT INTO education_periods(center,year_id,title,starts_on,ends_on) VALUES($1,$2,$3,$4,$5) RETURNING id", c, v.ID, period.Title, period.StartsOn, period.EndsOn).Scan(&period.ID)
				if e != nil {
					return v, v.ID, 0, e
				}
			} else {
				found := false
				for _, prior := range old.Periods {
					if prior.ID == period.ID {
						found = true
					}
				}
				if !found {
					return v, v.ID, 0, Invalid
				}
				_, e := tx.ExecContext(ctx, "UPDATE education_periods SET title=$3,starts_on=$4,ends_on=$5 WHERE center=$1 AND id::text=$2", c, period.ID, period.Title, period.StartsOn, period.EndsOn)
				if e != nil {
					return v, v.ID, 0, e
				}
			}
		}
		return v, v.ID, v.Revision, nil
	})
}
