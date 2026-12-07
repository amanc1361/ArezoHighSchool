package weekly

import (
	"arezo/internal/access"
	"arezo/internal/calendar"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"github.com/lib/pq"
	"sort"
	"time"
)

// Source locks prevent predicate changes (new enrollments, blackouts, stock and
// eligibility) between revalidation and reservation. Publication is rare; these
// short-lived shared locks favour correctness until impact-aware writers exist.
const publicationSourceLocks = `LOCK TABLE accounts,calendar_bell_patterns,calendar_blackouts,calendar_session_draft_instructors,calendar_session_drafts,calendar_weekly_classes,calendar_weekly_entries,calendar_weekly_goals,calendar_weekly_instructors,calendar_weekly_plans,centers,education_catalog,education_classes,education_instructor_courses,education_instructors,education_offering_equipment,education_offering_instructors,education_offerings,education_periods,education_resource_definitions,education_space_equipment,education_spaces,education_years,memberships,roles,student_class_memberships,student_enrollments,student_unit_selections IN SHARE MODE`

func authorizePublish(ctx context.Context, db *sql.DB, h []byte, c, permission string) error {
	tx, e := db.BeginTx(ctx, nil)
	if e != nil {
		return e
	}
	defer tx.Rollback()
	_, e = access.Require(ctx, tx, h, c, permission)
	return e
}
func publicationError(e error) error {
	var p *pq.Error
	if errors.As(e, &p) {
		if p.Code == "23P01" || p.Code == "40001" || p.Code == "40P01" {
			return RuleError{"منبع یا اطلاعات هم‌زمان تغییر کرد؛ انتشار انجام نشد. بررسی نهایی را دوباره بگیرید."}
		}
		if p.Code == "23514" || p.Code == "23503" {
			return RuleError{"اطلاعات مرجع تغییر کرده یا با برنامهٔ قطعی مرتبط است؛ ابتدا نسخه را بازبینی کنید."}
		}
	}
	return e
}
func publicationByID(ctx context.Context, tx *sql.Tx, c, id string) (Publication, error) {
	var v Publication
	var at time.Time
	e := tx.QueryRowContext(ctx, `SELECT p.id,p.plan_id,p.title,p.revision,p.plan_revision,p.starts_on::text,p.ends_on::text,p.timezone,p.status,p.published_at,(SELECT count(*) FROM calendar_published_sessions s WHERE s.center=p.center AND s.publication_id=p.id),(SELECT count(*) FROM calendar_published_sessions s WHERE s.center=p.center AND s.publication_id=p.id AND s.state='cancelled') FROM calendar_publications p WHERE p.center=$1 AND p.id::text=$2`, c, id).Scan(&v.ID, &v.PlanID, &v.Title, &v.Revision, &v.PlanRevision, &v.StartsOn, &v.EndsOn, &v.Timezone, &v.Status, &at, &v.Sessions, &v.Cancelled)
	if e == sql.ErrNoRows {
		e = Missing
	}
	v.PublishedAt = at.Format(time.RFC3339)
	return v, e
}
func eligibleAccounts(index studentIndex, offering, date string) []int64 {
	set := map[int64]bool{}
	for _, x := range index[offering] {
		if x.start <= date && x.end >= date {
			set[x.account] = true
		}
	}
	out := []int64{}
	for id := range set {
		out = append(out, id)
	}
	sort.Slice(out, func(i, j int) bool { return out[i] < out[j] })
	return out
}

type preparedState struct {
	Plan    Record
	Preview OccurrencePreview
	Roster  map[string][]int64
}

func prepareState(ctx context.Context, tx *sql.Tx, c, id string, q PreviewQuery) (preparedState, PublicationPreparation, []byte, error) {
	state := preparedState{}
	summary := PublicationPreparation{PlanRevision: q.ExpectedRevision, Issues: []PublicationIssue{}}
	v, e := load(ctx, tx, c, id, false)
	if e != nil {
		return state, summary, nil, e
	}
	preview, e := previewInTx(ctx, tx, c, id, q, true)
	if e != nil {
		return state, summary, nil, e
	}
	state.Plan = v
	state.Preview = preview
	state.Roster = map[string][]int64{}
	index, e := previewStudents(ctx, tx, c, v, q)
	if e != nil {
		return state, summary, nil, e
	}
	add := func(date, title, message string) {
		summary.BlockerCount++
		if len(summary.Issues) < 100 {
			summary.Issues = append(summary.Issues, PublicationIssue{date, title, message})
		}
	}
	structural := map[string]bool{"pattern.inactive": true, "pattern.dates": true, "offering.changed": true, "class.inactive": true, "plan.inactive": true}
	for _, x := range preview.PlanBlockers {
		if structural[x.Code] {
			add("", v.Title, x.Message)
		}
	}
	summary.Skipped = preview.Skipped
	summary.TeachingMinutes = preview.TeachingMinutes
	now := time.Now()
	for _, x := range preview.Items {
		if x.Status == "skipped" {
			continue
		}
		summary.Sessions++
		start, e := calendar.LocalInstant(x.Date, x.StartMinute, preview.Timezone)
		if e != nil {
			add(x.Date, x.OfferingTitle, "زمان محلی جلسه مبهم یا نامعتبر است.")
		} else if !start.After(now) {
			add(x.Date, x.OfferingTitle, "جلسهٔ گذشته یا آغازشده قابل انتشار نیست؛ بازهٔ آینده انتخاب کنید.")
		}
		for _, issue := range x.Blockers {
			add(x.Date, x.OfferingTitle, issue.Message)
		}
		var offering string
		for _, entry := range v.Entries {
			if entry.ID == x.EntryID {
				offering = entry.OfferingID
				break
			}
		}
		state.Roster[x.Date+"/"+x.EntryID] = eligibleAccounts(index, offering, x.Date)
	}
	if summary.Sessions == 0 {
		add("", v.Title, "در این بازه جلسهٔ قابل انتشار وجود ندارد.")
	}
	stable := preview
	stable.CheckedAt = ""
	raw, _ := json.Marshal(struct {
		Plan    Record
		Preview OccurrencePreview
		Roster  map[string][]int64
	}{v, stable, state.Roster})
	hash := sha256.Sum256(raw)
	return state, summary, hash[:], nil
}
func (s Postgres) Prepare(ctx context.Context, h []byte, c, id string, q PreviewQuery) (PublicationPreparation, error) {
	tx, e := s.DB.BeginTx(ctx, &sql.TxOptions{Isolation: sql.LevelRepeatableRead})
	if e != nil {
		return PublicationPreparation{}, e
	}
	defer tx.Rollback()
	actor, e := access.Require(ctx, tx, h, c, "calendar.publications.publish")
	if e != nil {
		return PublicationPreparation{}, e
	}
	_, out, hash, e := prepareState(ctx, tx, c, id, q)
	if e != nil {
		return out, e
	}
	if out.BlockerCount > 0 {
		return out, nil
	}
	raw, _ := json.Marshal(q)
	var expiry time.Time
	e = tx.QueryRowContext(ctx, `INSERT INTO calendar_publication_preparations(center,actor_id,plan_id,query,state_hash) VALUES($1,$2,$3,$4,$5) RETURNING id,expires_at`, c, actor.ID, id, string(raw), hash).Scan(&out.Token, &expiry)
	if e != nil {
		return out, e
	}
	out.ExpiresAt = expiry.Format(time.RFC3339)
	return out, tx.Commit()
}
func (s Postgres) Publish(ctx context.Context, h []byte, c string, cmd PublishCommand) (out Publication, result error) {
	defer func() { result = publicationError(result) }()
	if e := authorizePublish(ctx, s.DB, h, c, "calendar.publications.publish"); e != nil {
		return out, e
	}
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	if _, e = tx.ExecContext(ctx, "SELECT pg_advisory_xact_lock(hashtext($1))", c+":calendar:publication"); e != nil {
		return out, e
	}
	if _, e = tx.ExecContext(ctx, publicationSourceLocks); e != nil {
		return out, e
	}
	actor, e := access.Require(ctx, tx, h, c, "calendar.publications.publish")
	if e != nil {
		return out, e
	}
	raw, _ := json.Marshal(cmd)
	fingerprint := sha256.Sum256(raw)
	var prior string
	var oldHash []byte
	e = tx.QueryRowContext(ctx, "SELECT publication_id,fingerprint FROM calendar_publication_commands WHERE center=$1 AND actor_id=$2 AND request_id=$3", c, actor.ID, cmd.RequestID).Scan(&prior, &oldHash)
	if e == nil {
		if string(oldHash) != string(fingerprint[:]) {
			return out, Conflict
		}
		return publicationByID(ctx, tx, c, prior)
	}
	if e != sql.ErrNoRows {
		return out, e
	}
	var plan string
	var queryJSON, stateHash []byte
	var expiry time.Time
	var consumed sql.NullTime
	e = tx.QueryRowContext(ctx, "SELECT plan_id,query,state_hash,expires_at,consumed_at FROM calendar_publication_preparations WHERE center=$1 AND id::text=$2 AND actor_id=$3 FOR UPDATE", c, cmd.Token, actor.ID).Scan(&plan, &queryJSON, &stateHash, &expiry, &consumed)
	if e == sql.ErrNoRows {
		return out, Missing
	}
	if e != nil {
		return out, e
	}
	if consumed.Valid {
		return out, Conflict
	}
	if !expiry.After(time.Now()) {
		return out, RuleError{"مهلت بررسی نهایی تمام شده است؛ دوباره بررسی کنید."}
	}
	var q PreviewQuery
	if e = json.Unmarshal(queryJSON, &q); e != nil {
		return out, e
	}
	state, summary, hash, e := prepareState(ctx, tx, c, plan, q)
	if e != nil {
		return out, e
	}
	if summary.BlockerCount > 0 || string(hash) != string(stateHash) {
		return out, RuleError{"اطلاعات نسبت به بررسی نهایی تغییر کرده است؛ انتشار انجام نشد. دوباره بررسی کنید."}
	}
	snapshot, _ := json.Marshal(state.Plan)
	e = tx.QueryRowContext(ctx, `INSERT INTO calendar_publications(center,plan_id,year_id,title,plan_revision,plan_snapshot,starts_on,ends_on,timezone,actor_id,reason) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`, c, plan, state.Plan.YearID, state.Plan.Title, state.Plan.Revision, string(snapshot), q.StartsOn, q.EndsOn, state.Preview.Timezone, actor.ID, cmd.Reason).Scan(&out.ID)
	if e != nil {
		return out, e
	}
	entries := map[string]Entry{}
	for _, x := range state.Plan.Entries {
		entries[x.ID] = x
	}
	for _, row := range state.Preview.Items {
		if row.Status == "skipped" {
			continue
		}
		entry := entries[row.EntryID]
		start, e := calendar.LocalInstant(row.Date, row.StartMinute, state.Preview.Timezone)
		if e != nil {
			return out, e
		}
		end, e := calendar.LocalInstant(row.Date, row.EndMinute, state.Preview.Timezone)
		if e != nil {
			return out, e
		}
		if !start.After(time.Now()) {
			return out, RuleError{"زمان آغاز یکی از جلسات گذشته است؛ انتشار انجام نشد."}
		}
		content, _ := json.Marshal(row)
		var session string
		e = tx.QueryRowContext(ctx, `INSERT INTO calendar_published_sessions(center,publication_id,year_id,entry_id,offering_id,class_id,space_id,session_date,start_minute,end_minute,teaching_minutes,starts_at,ends_at,lesson_kind,snapshot) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING id`, c, out.ID, state.Plan.YearID, entry.ID, entry.OfferingID, entry.ClassID, entry.SpaceID, row.Date, row.StartMinute, row.EndMinute, row.TeachingMinutes, start, end, entry.LessonKind, string(content)).Scan(&session)
		if e != nil {
			return out, e
		}
		reserve := func(kind, key string) error {
			_, e := tx.ExecContext(ctx, `INSERT INTO calendar_reservations(center,session_id,kind,resource_key,starts_at,ends_at) VALUES($1,$2,$3,$4,$5,$6)`, c, session, kind, key, start, end)
			return e
		}
		if e = reserve("class", entry.ClassID); e != nil {
			return out, e
		}
		if e = reserve("space", entry.SpaceID); e != nil {
			return out, e
		}
		for _, teacher := range entry.InstructorIDs {
			var account int64
			if e = tx.QueryRowContext(ctx, "SELECT account_id FROM education_instructors WHERE center=$1 AND id=$2", c, teacher).Scan(&account); e != nil {
				return out, e
			}
			if _, e = tx.ExecContext(ctx, "INSERT INTO calendar_published_instructors VALUES($1,$2,$3,$4,$5)", c, session, state.Plan.YearID, teacher, account); e != nil {
				return out, e
			}
			if e = reserve("instructor", fmt.Sprint(account)); e != nil {
				return out, e
			}
		}
		for _, account := range state.Roster[row.Date+"/"+row.EntryID] {
			if _, e = tx.ExecContext(ctx, "INSERT INTO calendar_published_students VALUES($1,$2,$3)", c, session, account); e != nil {
				return out, e
			}
			if e = reserve("student", fmt.Sprint(account)); e != nil {
				return out, e
			}
		}
	}
	if _, e = tx.ExecContext(ctx, "UPDATE calendar_publication_preparations SET consumed_at=now() WHERE center=$1 AND id::text=$2", c, cmd.Token); e != nil {
		return out, e
	}
	if _, e = tx.ExecContext(ctx, "INSERT INTO calendar_publication_commands VALUES($1,$2,$3,$4,$5)", c, actor.ID, cmd.RequestID, fingerprint[:], out.ID); e != nil {
		return out, e
	}
	if _, e = tx.ExecContext(ctx, "INSERT INTO calendar_publication_events(center,publication_id,actor_id,action,reason,revision) VALUES($1,$2,$3,'publish',$4,1)", c, out.ID, actor.ID, cmd.Reason); e != nil {
		return out, e
	}
	out, e = publicationByID(ctx, tx, c, out.ID)
	if e != nil {
		return out, e
	}
	return out, tx.Commit()
}
