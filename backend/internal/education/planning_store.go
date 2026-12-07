package education

import (
	"arezo/internal/access"
	"context"
	"database/sql"
	"errors"
	"fmt"
	"github.com/lib/pq"
)

func planningRead[T any](ctx context.Context, p Postgres, h []byte, c string, run func(*sql.Tx) (T, error)) (T, error) {
	var zero T
	tx, e := p.DB.BeginTx(ctx, &sql.TxOptions{Isolation: sql.LevelRepeatableRead})
	if e != nil {
		return zero, e
	}
	defer tx.Rollback()
	if _, e = readActor(ctx, tx, h, c); e != nil {
		return zero, e
	}
	return run(tx)
}

// table and predicate are internal constants, never request values.
func planningIDs(ctx context.Context, tx *sql.Tx, table, predicate string, args []any, page int) ([]string, int, error) {
	var count int
	if e := tx.QueryRowContext(ctx, "SELECT count(*) FROM "+table+" x WHERE x.deleted_at IS NULL AND "+predicate, args...).Scan(&count); e != nil {
		return nil, 0, e
	}
	values := append(append([]any{}, args...), (page-1)*20)
	rows, e := tx.QueryContext(ctx, "SELECT x.id FROM "+table+" x WHERE x.deleted_at IS NULL AND "+predicate+fmt.Sprintf(" ORDER BY x.title,x.id LIMIT 20 OFFSET $%d", len(values)), values...)
	if e != nil {
		return nil, 0, e
	}
	defer rows.Close()
	ids := []string{}
	for rows.Next() {
		var id string
		if e = rows.Scan(&id); e != nil {
			return nil, 0, e
		}
		ids = append(ids, id)
	}
	return ids, count, rows.Err()
}

const planningFilter = `x.deleted_at IS NULL AND x.center=$1 AND ($2='' OR strpos(translate(x.title||' '||x.code,'يك','یک'),$2)>0) AND ($3='' OR x.id::text=$3)`

func guardPlanningRevision(ctx context.Context, tx *sql.Tx, table, c, id string, expected int) (int, error) {
	if id == "" {
		return 1, nil
	}
	var revision int
	e := tx.QueryRowContext(ctx, "SELECT revision FROM "+table+" WHERE deleted_at IS NULL AND center=$1 AND id::text=$2 FOR UPDATE", c, id).Scan(&revision)
	if e != nil {
		return 0, mapError(e)
	}
	if revision != expected {
		return 0, Conflict
	}
	return revision + 1, nil
}
func requireDefinition(ctx context.Context, tx *sql.Tx, c, id, kind string, active bool) error {
	var enabled bool
	e := tx.QueryRowContext(ctx, "SELECT active FROM education_resource_definitions WHERE deleted_at IS NULL AND center=$1 AND id::text=$2 AND kind=$3 FOR SHARE", c, id, kind).Scan(&enabled)
	if e != nil {
		return mapError(e)
	}
	if active && !enabled {
		return rule("نوع فضا یا تجهیز انتخاب‌شده غیرفعال است.")
	}
	return nil
}
func requireCatalog(ctx context.Context, tx *sql.Tx, c, id, kind string, active bool) error {
	var enabled bool
	e := tx.QueryRowContext(ctx, "SELECT active FROM education_catalog WHERE deleted_at IS NULL AND center=$1 AND id::text=$2 AND kind=$3 FOR SHARE", c, id, kind).Scan(&enabled)
	if e != nil {
		return mapError(e)
	}
	if active && !enabled {
		return rule("تعریف آموزشی انتخاب‌شده غیرفعال است.")
	}
	return nil
}
func requirePlanningYear(ctx context.Context, tx *sql.Tx, c, id string, active bool) (Year, error) {
	y, e := loadYear(ctx, tx, c, id, "FOR SHARE")
	if e != nil {
		return y, e
	}
	if active && !y.Active {
		return y, rule("سال تحصیلی غیرفعال است.")
	}
	return y, nil
}
func loadDefinition(ctx context.Context, tx *sql.Tx, c, id string) (ResourceDefinition, error) {
	var v ResourceDefinition
	e := tx.QueryRowContext(ctx, "SELECT id,kind,code,title,active,revision FROM education_resource_definitions WHERE deleted_at IS NULL AND center=$1 AND id::text=$2", c, id).Scan(&v.ID, &v.Kind, &v.Code, &v.Title, &v.Active, &v.Revision)
	return v, mapError(e)
}
func (p Postgres) Definitions(ctx context.Context, h []byte, c string, q Query) (Page[ResourceDefinition], error) {
	return planningRead(ctx, p, h, c, func(tx *sql.Tx) (Page[ResourceDefinition], error) {
		out := Page[ResourceDefinition]{Items: []ResourceDefinition{}, Page: q.Page, PageSize: 20}
		ids, total, e := planningIDs(ctx, tx, "education_resource_definitions", planningFilter+" AND x.kind=$4", []any{c, q.Search, q.ID, q.Kind}, q.Page)
		out.Total = total
		if e != nil {
			return out, e
		}
		for _, id := range ids {
			v, e := loadDefinition(ctx, tx, c, id)
			if e != nil {
				return out, e
			}
			out.Items = append(out.Items, v)
		}
		return out, nil
	})
}
func (p Postgres) SaveDefinition(ctx context.Context, h []byte, c, id string, cmd Command[ResourceDefinition]) (ResourceDefinition, error) {
	return command(ctx, p, h, c, cmd.RequestID, struct {
		ID      string
		Command Command[ResourceDefinition]
	}{id, cmd}, func(tx *sql.Tx, a access.Actor) (ResourceDefinition, string, int, error) {
		v := cmd.Value
		revision, e := guardPlanningRevision(ctx, tx, "education_resource_definitions", c, id, cmd.ExpectedRevision)
		if e != nil {
			return v, id, 0, planningWriteError(e)
		}
		if id == "" {
			e = tx.QueryRowContext(ctx, "INSERT INTO education_resource_definitions(center,kind,code,title,active) VALUES($1,$2,$3,$4,$5) RETURNING id", c, v.Kind, v.Code, v.Title, v.Active).Scan(&id)
		} else {
			var old ResourceDefinition
			old, e = loadDefinition(ctx, tx, c, id)
			if e == nil && old.Kind != v.Kind {
				return v, id, 0, Conflict
			}
			if e == nil {
				_, e = tx.ExecContext(ctx, "UPDATE education_resource_definitions SET code=$3,title=$4,active=$5,revision=$6 WHERE center=$1 AND id=$2", c, id, v.Code, v.Title, v.Active, revision)
			}
		}
		if e != nil {
			return v, id, 0, planningWriteError(e)
		}
		v, e = loadDefinition(ctx, tx, c, id)
		return v, id, revision, e
	})
}
func loadSpace(ctx context.Context, tx *sql.Tx, c, id string) (SpaceRecord, error) {
	v := SpaceRecord{Equipment: []StockItem{}}
	e := tx.QueryRowContext(ctx, `SELECT s.id,s.code,s.title,s.kind_id,k.title,s.capacity,s.location,s.active,s.revision FROM education_spaces s JOIN education_resource_definitions k ON k.center=s.center AND k.id=s.kind_id WHERE s.deleted_at IS NULL AND s.center=$1 AND s.id::text=$2`, c, id).Scan(&v.ID, &v.Code, &v.Title, &v.KindID, &v.KindTitle, &v.Capacity, &v.Location, &v.Active, &v.Revision)
	if e != nil {
		return v, mapError(e)
	}
	items, e := loadStock(ctx, tx, c, id, "space")
	v.Equipment = items
	return v, e
}
func loadStock(ctx context.Context, tx *sql.Tx, c, id, owner string) ([]StockItem, error) {
	out := []StockItem{}
	table, column := "education_space_equipment", "space_id"
	if owner == "offering" {
		table, column = "education_offering_equipment", "offering_id"
	}
	rows, e := tx.QueryContext(ctx, "SELECT d.id,d.title,e.quantity FROM "+table+" e JOIN education_resource_definitions d ON d.center=e.center AND d.id=e.equipment_id WHERE e.center=$1 AND e."+column+"::text=$2 ORDER BY d.title,d.id", c, id)
	if e != nil {
		return out, e
	}
	defer rows.Close()
	for rows.Next() {
		var v StockItem
		if e = rows.Scan(&v.ID, &v.Title, &v.Quantity); e != nil {
			return out, e
		}
		out = append(out, v)
	}
	return out, rows.Err()
}
func writeStock(ctx context.Context, tx *sql.Tx, c, id, owner string, items []StockItem, active bool) error {
	table, column := "education_space_equipment", "space_id"
	if owner == "offering" {
		table, column = "education_offering_equipment", "offering_id"
	}
	for _, item := range items {
		if e := requireDefinition(ctx, tx, c, item.ID, "equipment", active); e != nil {
			return e
		}
	}
	if _, e := tx.ExecContext(ctx, "DELETE FROM "+table+" WHERE center=$1 AND "+column+"=$2", c, id); e != nil {
		return e
	}
	for _, item := range items {
		if _, e := tx.ExecContext(ctx, "INSERT INTO "+table+"(center,"+column+",equipment_id,quantity) VALUES($1,$2,$3,$4)", c, id, item.ID, item.Quantity); e != nil {
			return e
		}
	}
	return nil
}
func (p Postgres) Spaces(ctx context.Context, h []byte, c string, q Query) (Page[SpaceRecord], error) {
	return planningRead(ctx, p, h, c, func(tx *sql.Tx) (Page[SpaceRecord], error) {
		out := Page[SpaceRecord]{Items: []SpaceRecord{}, Page: q.Page, PageSize: 20}
		ids, total, e := planningIDs(ctx, tx, "education_spaces", planningFilter, []any{c, q.Search, q.ID}, q.Page)
		out.Total = total
		if e != nil {
			return out, e
		}
		for _, id := range ids {
			v, e := loadSpace(ctx, tx, c, id)
			if e != nil {
				return out, e
			}
			out.Items = append(out.Items, v)
		}
		return out, nil
	})
}
func (p Postgres) Space(ctx context.Context, h []byte, c, id string) (SpaceRecord, error) {
	return planningRead(ctx, p, h, c, func(tx *sql.Tx) (SpaceRecord, error) { return loadSpace(ctx, tx, c, id) })
}
func (p Postgres) SaveSpace(ctx context.Context, h []byte, c, id string, cmd Command[SpaceRecord]) (SpaceRecord, error) {
	return command(ctx, p, h, c, cmd.RequestID, struct {
		ID      string
		Command Command[SpaceRecord]
	}{id, cmd}, func(tx *sql.Tx, a access.Actor) (SpaceRecord, string, int, error) {
		v := cmd.Value
		revision, e := guardPlanningRevision(ctx, tx, "education_spaces", c, id, cmd.ExpectedRevision)
		if e != nil {
			return v, id, 0, planningWriteError(e)
		}
		if e = requireDefinition(ctx, tx, c, v.KindID, "space-type", v.Active); e != nil {
			return v, id, 0, planningWriteError(e)
		}
		if id == "" {
			e = tx.QueryRowContext(ctx, "INSERT INTO education_spaces(center,code,title,kind_id,capacity,location,active) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id", c, v.Code, v.Title, v.KindID, v.Capacity, v.Location, v.Active).Scan(&id)
		} else {
			_, e = tx.ExecContext(ctx, "UPDATE education_spaces SET code=$3,title=$4,kind_id=$5,capacity=$6,location=$7,active=$8,revision=$9 WHERE center=$1 AND id=$2", c, id, v.Code, v.Title, v.KindID, v.Capacity, v.Location, v.Active, revision)
		}
		if e != nil {
			return v, id, 0, planningWriteError(e)
		}
		if e = writeStock(ctx, tx, c, id, "space", v.Equipment, v.Active); e != nil {
			return v, id, 0, planningWriteError(e)
		}
		v, e = loadSpace(ctx, tx, c, id)
		return v, id, revision, e
	})
}

func planningWriteError(e error) error {
	var p *pq.Error
	if errors.As(e, &p) && p.Code == "23505" {
		return rule("این کد یا ترکیب آموزشی قبلاً ثبت شده است. مورد موجود را ویرایش یا کد دیگری انتخاب کنید.")
	}
	return e
}
