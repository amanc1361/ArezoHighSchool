package education

import (
	"arezo/internal/access"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"github.com/lib/pq"
	"strconv"
	"strings"
)

type Postgres struct{ DB *sql.DB }

func readActor(ctx context.Context, tx *sql.Tx, h []byte, c string) (access.Actor, error) {
	a, e := access.Require(ctx, tx, h, c, "education.view")
	if errors.Is(e, access.Denied) {
		return access.Require(ctx, tx, h, c, "education.manage")
	}
	return a, e
}

// All writes carry an idempotency key and keep their audit record in the same transaction.
func command[T any](ctx context.Context, p Postgres, h []byte, center, request string, payload any, run func(*sql.Tx, access.Actor) (T, string, int, error)) (T, error) {
	return commandAs(ctx, p, h, center, request, payload, func(ctx context.Context, tx *sql.Tx, h []byte, c string) (access.Actor, error) {
		return access.Require(ctx, tx, h, c, "education.manage")
	}, run)
}

func commandAs[T any](ctx context.Context, p Postgres, h []byte, center, request string, payload any, authorize func(context.Context, *sql.Tx, []byte, string) (access.Actor, error), run func(*sql.Tx, access.Actor) (T, string, int, error)) (T, error) {
	var out T
	tx, e := p.DB.BeginTx(ctx, nil)
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	a, e := authorize(ctx, tx, h, center)
	if e != nil {
		return out, e
	}
	if _, e = tx.ExecContext(ctx, "SELECT pg_advisory_xact_lock(hashtext($1))", center+":"+strconv.FormatInt(a.ID, 10)+":"+request); e != nil {
		return out, e
	}
	raw, _ := json.Marshal(payload)
	sum := sha256.Sum256(raw)
	var prior, old []byte
	e = tx.QueryRowContext(ctx, "SELECT fingerprint,response FROM education_commands WHERE center=$1 AND actor_id=$2 AND request_id=$3", center, a.ID, request).Scan(&prior, &old)
	if e == nil {
		if string(prior) != string(sum[:]) {
			return out, Conflict
		}
		var deleted bool
		if e = tx.QueryRowContext(ctx, "SELECT coalesce((SELECT action='delete' FROM deletion_events WHERE center=$1 AND record_key=($2::jsonb->>'id') ORDER BY id DESC LIMIT 1),false)", center, string(old)).Scan(&deleted); e != nil {
			return out, e
		}
		if deleted {
			return out, Missing
		}
		e = json.Unmarshal(old, &out)
		return out, e
	}
	if !errors.Is(e, sql.ErrNoRows) {
		return out, e
	}
	out, id, revision, e := run(tx, a)
	if e != nil {
		return out, mapError(e)
	}
	response, _ := json.Marshal(out)
	if _, e = tx.ExecContext(ctx, "INSERT INTO education_commands VALUES($1,$2,$3,$4,$5)", center, a.ID, request, sum[:], string(response)); e != nil {
		return out, mapError(e)
	}
	if _, e = tx.ExecContext(ctx, "INSERT INTO education_audit(center,actor_id,resource,resource_id,revision,content) VALUES($1,$2,$3,$4,$5,$6)", center, a.ID, fmt.Sprintf("%T", out), id, revision, string(response)); e != nil {
		return out, e
	}
	return out, tx.Commit()
}
func mapError(e error) error {
	var p *pq.Error
	if errors.As(e, &p) {
		if p.Code == "23514" {
			if p.Message == "future published schedule depends on this record; withdraw future sessions before changing it" {
				return rule("این اطلاعات به جلسات آیندهٔ منتشرشده متصل است؛ ابتدا جلسات آیندهٔ نسخهٔ مربوط را لغو کنید.")
			}
			switch p.Message {
			case "published offering identity is fixed; create a new offering", "published learning offering identity is fixed":
				return rule("هویت این ارائه در سابقهٔ جلسات قطعی استفاده شده است؛ برای تغییر درس، کلاس، سال یا دوره، ارائهٔ تازه تعریف کنید.")
			case "published learning course modules are fixed":
				return rule("پودمان‌های این درس در فعالیت منتشرشده استفاده شده‌اند؛ برای ساختار جدید، درس تازه تعریف کنید.")
			case "capacity below allocated seats":
				return rule("ظرفیت جدید از تعداد هنرجویان ثبت‌نام‌شده در بعضی تاریخ‌ها کمتر است؛ ابتدا عضویت‌های آن بازه را تعیین تکلیف کنید.")
			case "year contains student enrollments":
				return rule("بازهٔ جدید سال، ثبت‌نام موجود را پوشش نمی‌دهد؛ ابتدا بازهٔ پرونده‌های وابسته را بررسی کنید.")
			case "period contains unit selections":
				return rule("بازهٔ جدید دوره، انتخاب واحد موجود را پوشش نمی‌دهد؛ ابتدا واحدهای وابسته را بررسی کنید.")
			}
		}
		switch p.Code {
		case "23505":
			return Conflict
		case "23503", "23514", "22P02":
			return Invalid
		}
	}
	if errors.Is(e, sql.ErrNoRows) {
		return Missing
	}
	return e
}

// ResolveQuestionReference is consumed inside the bank's own transaction. Shared locks
// prevent archiving or renaming a referenced entry halfway through a save.
func ResolveQuestionReference(ctx context.Context, tx *sql.Tx, center, course, topic string) (string, string, error) {
	var title string
	e := tx.QueryRowContext(ctx, "SELECT title FROM education_catalog WHERE deleted_at IS NULL AND center=$1 AND id::text=$2 AND kind='course' AND active FOR SHARE", center, course).Scan(&title)
	if errors.Is(e, sql.ErrNoRows) {
		return "", "", Invalid
	}
	return title, "", e
}
func (p Postgres) Catalog(ctx context.Context, h []byte, c string, q Query) (Page[Catalog], error) {
	out := Page[Catalog]{Items: []Catalog{}, Page: q.Page, PageSize: 20}
	tx, e := p.DB.BeginTx(ctx, nil)
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	// Designers can select course/topic metadata without receiving education administration rights.
	_, e = readActor(ctx, tx, h, c)
	if errors.Is(e, access.Denied) && (q.Kind == "course" || q.Kind == "topic") {
		_, e = access.Require(ctx, tx, h, c, "questions.design")
	}
	if e != nil {
		return out, e
	}
	const filter = ` FROM education_catalog WHERE deleted_at IS NULL AND center=$1 AND kind=$2 AND ($3='' OR strpos(translate(title||' '||code,'يك','یک'),$3)>0) AND ($4='' OR parent_id::text=$4) AND ($5='' OR id::text=$5)`
	if e = tx.QueryRowContext(ctx, "SELECT count(*)"+filter, c, q.Kind, q.Search, q.ParentID, q.ID).Scan(&out.Total); e != nil {
		return out, e
	}
	rows, e := tx.QueryContext(ctx, "SELECT id,kind,code,title,coalesce(parent_id::text,''),active,revision,coalesce((SELECT parent.title FROM education_catalog parent WHERE parent.center=education_catalog.center AND parent.id=education_catalog.parent_id),''),branch,course_type,coalesce(track_id::text,''),modules"+filter+" ORDER BY active DESC,title,id LIMIT 20 OFFSET $6", c, q.Kind, q.Search, q.ParentID, q.ID, (q.Page-1)*20)
	if e != nil {
		return out, e
	}
	defer rows.Close()
	for rows.Next() {
		var v Catalog
		var modules []byte
		if e = rows.Scan(&v.ID, &v.Kind, &v.Code, &v.Title, &v.ParentID, &v.Active, &v.Revision, &v.ParentTitle, &v.Branch, &v.CourseType, &v.TrackID, &modules); e != nil {
			return out, e
		}
		if e = json.Unmarshal(modules, &v.Modules); e != nil {
			return out, e
		}
		out.Items = append(out.Items, v)
	}
	return out, rows.Err()
}
func (p Postgres) SaveCatalog(ctx context.Context, h []byte, c, id string, cmd Command[Catalog]) (Catalog, error) {
	return command(ctx, p, h, c, cmd.RequestID, struct {
		ID      string
		Command Command[Catalog]
	}{id, cmd}, func(tx *sql.Tx, a access.Actor) (Catalog, string, int, error) {
		v := cmd.Value
		v.Title = strings.TrimSpace(v.Title)
		v.Code = strings.TrimSpace(v.Code)
		v.ID = id
		v.ParentTitle = ""
		modules, _ := json.Marshal(v.Modules)
		if v.Kind == "course" {
			var branch string
			e := tx.QueryRowContext(ctx, "SELECT branch FROM education_catalog WHERE deleted_at IS NULL AND center=$1 AND id::text=$2 AND kind='track' AND active FOR SHARE", c, v.TrackID).Scan(&branch)
			if e != nil {
				return v, id, 0, Invalid
			}
			v.Branch = branch
			if v.CourseType == "modular" && branch != "technical" {
				return v, id, 0, Invalid
			}
		}

		if v.Kind == "topic" {
			var ok bool
			e := tx.QueryRowContext(ctx, "SELECT active,title FROM education_catalog WHERE deleted_at IS NULL AND center=$1 AND id::text=$2 AND kind='course' FOR SHARE", c, v.ParentID).Scan(&ok, &v.ParentTitle)
			if e != nil || (!ok && v.Active) {
				if e == nil || errors.Is(e, sql.ErrNoRows) {
					e = Invalid
				}
				return v, id, 0, e
			}
		}
		if id == "" {
			e := tx.QueryRowContext(ctx, `INSERT INTO education_catalog(center,kind,code,title,parent_id,parent_kind,active,branch,course_type,track_id,modules) VALUES($1,$2,$3,$4,NULLIF($5,'')::uuid,CASE WHEN $2='topic' THEN 'course' END,$6,$7,$8,NULLIF($9,'')::uuid,$10) RETURNING id,revision`, c, v.Kind, v.Code, v.Title, v.ParentID, v.Active, v.Branch, v.CourseType, v.TrackID, string(modules)).Scan(&v.ID, &v.Revision)
			return v, v.ID, v.Revision, e
		}
		// Identity and parent of an existing definition cannot silently change.
		var revision int
		var kind, parent string
		e := tx.QueryRowContext(ctx, "SELECT revision,kind,coalesce(parent_id::text,'') FROM education_catalog WHERE deleted_at IS NULL AND center=$1 AND id::text=$2 FOR UPDATE", c, id).Scan(&revision, &kind, &parent)
		if e != nil {
			return v, id, 0, e
		}
		if revision != cmd.ExpectedRevision || kind != v.Kind || parent != v.ParentID {
			return v, id, 0, Conflict
		}
		v.Revision = revision + 1
		_, e = tx.ExecContext(ctx, "UPDATE education_catalog SET code=$3,title=$4,active=$5,revision=$6,branch=$7,course_type=$8,track_id=NULLIF($9,'')::uuid,modules=$10 WHERE center=$1 AND id::text=$2", c, id, v.Code, v.Title, v.Active, v.Revision, v.Branch, v.CourseType, v.TrackID, string(modules))
		return v, id, v.Revision, e
	})
}
