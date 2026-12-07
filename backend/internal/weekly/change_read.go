package weekly

import (
	"arezo/internal/access"
	"arezo/internal/sessions"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"strconv"
	"time"
)

func changeReader(ctx context.Context, tx *sql.Tx, h []byte, c string) (bool, error) {
	if _, e := access.Require(ctx, tx, h, c, "calendar.changes.manage"); e == nil {
		return true, nil
	} else if !errors.Is(e, access.Denied) {
		return false, e
	}
	_, e := access.Require(ctx, tx, h, c, "calendar.changes.view")
	return false, e
}

type changeState struct {
	Source                            ChangeSource
	YearID, OfferingID, ClassID, Kind string
	StartsAt, EndsAt                  time.Time
	Teachers                          []string
	Accounts, Students                []int64
	Plan                              Record
}

func loadChange(ctx context.Context, tx *sql.Tx, c, id string, manage bool) (changeState, error) {
	out := changeState{}
	v := &out.Source
	var raw, plan []byte
	e := tx.QueryRowContext(ctx, `SELECT `+publishedColumns+`,s.year_id,s.offering_id,s.class_id,s.space_id,s.lesson_kind,s.starts_at,s.ends_at,p.timezone,p.plan_snapshot,COALESCE(ar.revision,0),COALESCE(ar.state,'draft'),COALESCE(ar.outcome,''),COALESCE((SELECT source_id::text FROM calendar_session_changes WHERE center=s.center AND replacement_id=s.id),''),COALESCE((SELECT replacement_id::text FROM calendar_session_changes WHERE center=s.center AND source_id=s.id AND replacement_id IS NOT NULL),'') FROM calendar_published_sessions s JOIN calendar_publications p ON p.center=s.center AND p.id=s.publication_id LEFT JOIN attendance_registers ar ON ar.center=s.center AND ar.session_id=s.id WHERE s.center=$1 AND s.id::text=$2`, c, id).Scan(&v.ID, &v.PublicationID, &v.Date, &v.StartMinute, &v.EndMinute, &v.TeachingMinutes, &v.State, &raw, &v.ChangeKind, &out.YearID, &out.OfferingID, &out.ClassID, &v.SpaceID, &out.Kind, &out.StartsAt, &out.EndsAt, &v.Timezone, &plan, &v.AttendanceRevision, &v.AttendanceState, &v.Outcome, &v.ParentID, &v.ReplacementID)
	if e == sql.ErrNoRows {
		return out, Missing
	}
	if e != nil {
		return out, e
	}
	if e = json.Unmarshal(raw, &v.Snapshot); e != nil {
		return out, e
	}
	if e = json.Unmarshal(plan, &out.Plan); e != nil {
		return out, e
	}
	zone, e := time.LoadLocation(v.Timezone)
	if e != nil {
		return out, e
	}
	v.Today = time.Now().In(zone).Format("2006-01-02")
	v.CanManage = manage
	v.CanCancel = manage && v.State == "scheduled" && out.StartsAt.After(time.Now()) && v.AttendanceRevision == 0 && v.ReplacementID == ""
	v.CanReschedule = v.CanCancel
	v.CanMakeup = manage && v.ReplacementID == "" && (v.State == "cancelled" || v.AttendanceState == "finalized" && v.Outcome == "not_held" && !out.EndsAt.After(time.Now()))
	// Names and ordering are inherited from the immutable plan snapshot.
	for _, entry := range out.Plan.Entries {
		if entry.ID == v.Snapshot.EntryID {
			out.Teachers = entry.InstructorIDs
			break
		}
	}
	rows, e := tx.QueryContext(ctx, "SELECT account_id FROM calendar_published_students WHERE center=$1 AND session_id::text=$2 ORDER BY account_id", c, id)
	if e != nil {
		return out, e
	}
	out.Students = []int64{}
	for rows.Next() {
		var account int64
		if e = rows.Scan(&account); e != nil {
			rows.Close()
			return out, e
		}
		out.Students = append(out.Students, account)
	}
	e = rows.Err()
	rows.Close()
	if e != nil {
		return out, e
	}
	for _, teacher := range out.Teachers {
		var account int64
		if e = tx.QueryRowContext(ctx, "SELECT account_id FROM calendar_published_instructors WHERE center=$1 AND session_id::text=$2 AND instructor_id::text=$3", c, id, teacher).Scan(&account); e != nil {
			return out, e
		}
		out.Accounts = append(out.Accounts, account)
	}
	return out, nil
}
func (s Postgres) ChangeDetail(ctx context.Context, h []byte, c, id string, p int) (ChangeDetail, error) {
	out := ChangeDetail{Events: Page[SessionChange]{Items: []SessionChange{}, Page: p, PageSize: 10}}
	tx, e := s.DB.BeginTx(ctx, &sql.TxOptions{Isolation: sql.LevelRepeatableRead})
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	manage, e := changeReader(ctx, tx, h, c)
	if e != nil {
		return out, e
	}
	state, e := loadChange(ctx, tx, c, id, manage)
	if e != nil {
		return out, e
	}
	out.Source = state.Source
	if e = tx.QueryRowContext(ctx, "SELECT count(*) FROM calendar_session_changes WHERE center=$1 AND (source_id::text=$2 OR replacement_id::text=$2)", c, id).Scan(&out.Events.Total); e != nil {
		return out, e
	}
	rows, e := tx.QueryContext(ctx, `SELECT ch.id,ch.source_id,COALESCE(ch.replacement_id::text,''),COALESCE(s.publication_id::text,''),ch.action,ch.reason,a.display_name,ch.created_at FROM calendar_session_changes ch JOIN accounts a ON a.id=ch.actor_id LEFT JOIN calendar_published_sessions s ON s.center=ch.center AND s.id=ch.replacement_id WHERE ch.center=$1 AND (ch.source_id::text=$2 OR ch.replacement_id::text=$2) ORDER BY ch.created_at DESC,ch.id LIMIT 10 OFFSET $3`, c, id, (p-1)*10)
	if e != nil {
		return out, e
	}
	defer rows.Close()
	for rows.Next() {
		var v SessionChange
		var at time.Time
		if e = rows.Scan(&v.ID, &v.SourceID, &v.ReplacementID, &v.PublicationID, &v.Action, &v.Reason, &v.Actor, &at); e != nil {
			return out, e
		}
		v.CreatedAt = at.Format(time.RFC3339)
		out.Events.Items = append(out.Events.Items, v)
	}
	return out, rows.Err()
}
func (s Postgres) ChangeSpaces(ctx context.Context, h []byte, c, id, q string, p int) (Page[sessions.Choice], error) {
	out := Page[sessions.Choice]{Items: []sessions.Choice{}, Page: p, PageSize: 20}
	tx, e := s.DB.BeginTx(ctx, &sql.TxOptions{Isolation: sql.LevelRepeatableRead})
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	if _, e = access.Require(ctx, tx, h, c, "calendar.changes.manage"); e != nil {
		return out, e
	}
	state, e := loadChange(ctx, tx, c, id, true)
	if e != nil {
		return out, e
	}
	where := `s.center=$1 AND s.active AND s.deleted_at IS NULL AND d.active AND d.deleted_at IS NULL AND s.kind_id=(SELECT space_kind_id FROM education_offerings WHERE center=$1 AND id::text=$2) AND ($3='' OR s.title ILIKE '%'||$3||'%' OR s.code ILIKE '%'||$3||'%')`
	if e = tx.QueryRowContext(ctx, "SELECT count(*) FROM education_spaces s JOIN education_resource_definitions d ON d.center=s.center AND d.id=s.kind_id WHERE "+where, c, state.OfferingID, q).Scan(&out.Total); e != nil {
		return out, e
	}
	rows, e := tx.QueryContext(ctx, "SELECT s.id,s.title,s.capacity FROM education_spaces s JOIN education_resource_definitions d ON d.center=s.center AND d.id=s.kind_id WHERE "+where+" ORDER BY s.title,s.id LIMIT 20 OFFSET $4", c, state.OfferingID, q, (p-1)*20)
	if e != nil {
		return out, e
	}
	defer rows.Close()
	for rows.Next() {
		var v sessions.Choice
		var capacity int
		if e = rows.Scan(&v.ID, &v.Title, &capacity); e != nil {
			return out, e
		}
		v.Active = true
		v.Detail = "ظرفیت: " + strconv.Itoa(capacity)
		out.Items = append(out.Items, v)
	}
	return out, rows.Err()
}
