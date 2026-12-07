package education

import (
	"arezo/internal/scheduling"
	"context"
	"database/sql"
	"fmt"
)

func validateNeed(ctx context.Context, tx *sql.Tx, c string, need SpaceNeed, active bool) error {
	if e := requireDefinition(ctx, tx, c, need.KindID, "space-type", active); e != nil {
		return e
	}
	for _, item := range need.Equipment {
		if e := requireDefinition(ctx, tx, c, item.ID, "equipment", active); e != nil {
			return e
		}
	}
	return nil
}
func checkSpaceRecord(space SpaceRecord, need SpaceNeed) SpaceCheck {
	source := scheduling.Space{ID: space.ID, KindID: space.KindID, Capacity: space.Capacity, Active: space.Active}
	request := scheduling.Requirements{Participants: need.Capacity, KindID: need.KindID}
	titles := map[string]string{}
	for _, item := range space.Equipment {
		source.Equipment = append(source.Equipment, scheduling.Equipment{ID: item.ID, Count: item.Quantity})
	}
	for _, item := range need.Equipment {
		request.Equipment = append(request.Equipment, scheduling.Equipment{ID: item.ID, Count: item.Quantity})
		titles[item.ID] = item.Title
	}
	out := SpaceCheck{SpaceID: space.ID, Title: space.Title, Capacity: space.Capacity, Blockers: []string{}}
	for _, b := range scheduling.CheckSpace(source, request) {
		switch b.Code {
		case "space.inactive":
			out.Blockers = append(out.Blockers, "این فضا غیرفعال است.")
		case "space.kind":
			out.Blockers = append(out.Blockers, "نوع فضا با نیاز ارائه مطابقت ندارد.")
		case "capacity.insufficient":
			out.Blockers = append(out.Blockers, fmt.Sprintf("ظرفیت ناکافی: نیاز %d نفر، ظرفیت فضا %d نفر.", b.Required, b.Available))
		case "equipment.insufficient":
			name := titles[b.ResourceID]
			if name == "" {
				name = "تجهیز انتخاب‌شده"
			}
			out.Blockers = append(out.Blockers, fmt.Sprintf("کمبود %s: نیاز %d، موجود %d.", name, b.Required, b.Available))
		default:
			out.Blockers = append(out.Blockers, "مشخصات ظرفیت یا تجهیزات معتبر نیست.")
		}
	}
	out.Suitable = len(out.Blockers) == 0
	return out
}
func (p Postgres) CheckSpaces(ctx context.Context, h []byte, c string, q Query, need SpaceNeed) (Page[SpaceCheck], error) {
	return planningRead(ctx, p, h, c, func(tx *sql.Tx) (Page[SpaceCheck], error) {
		out := Page[SpaceCheck]{Items: []SpaceCheck{}, Page: q.Page, PageSize: 20}
		if e := validateNeed(ctx, tx, c, need, true); e != nil {
			return out, e
		}
		for i := range need.Equipment {
			var name string
			if e := tx.QueryRowContext(ctx, "SELECT title FROM education_resource_definitions WHERE deleted_at IS NULL AND center=$1 AND id::text=$2", c, need.Equipment[i].ID).Scan(&name); e != nil {
				return out, e
			}
			need.Equipment[i].Title = name
		}
		ids, total, e := planningIDs(ctx, tx, "education_spaces", planningFilter, []any{c, q.Search, q.ID}, q.Page)
		out.Total = total
		if e != nil {
			return out, e
		}
		for _, id := range ids {
			space, e := loadSpace(ctx, tx, c, id)
			if e != nil {
				return out, e
			}
			out.Items = append(out.Items, checkSpaceRecord(space, need))
		}
		return out, nil
	})
}
