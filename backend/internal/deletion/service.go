package deletion

import (
	"arezo/internal/access"
	"arezo/internal/enrollment"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"errors"
	"fmt"
	"github.com/lib/pq"
	"strings"
)

var Missing = errors.New("record missing")
var Conflict = errors.New("record changed")
var Invalid = errors.New("invalid deletion command")

type RuleError struct{ Message string }

func (e RuleError) Error() string { return e.Message }

type Service struct{ DB *sql.DB }
type Record struct {
	Resource  string `json:"resource"`
	Label     string `json:"label"`
	Key       string `json:"key"`
	Title     string `json:"title"`
	DeletedAt string `json:"deletedAt"`
}
type Preview struct {
	Record
	Token    string   `json:"token"`
	Allowed  bool     `json:"allowed"`
	Blockers []string `json:"blockers"`
	Effects  []string `json:"effects"`
}
type Resource struct {
	Code  string `json:"code"`
	Label string `json:"label"`
}
type Page struct {
	Items     []Record   `json:"items"`
	Resources []Resource `json:"resources"`
	Total     int        `json:"total"`
	Page      int        `json:"page"`
	PageSize  int        `json:"pageSize"`
}
type Command struct {
	RequestID string `json:"requestId"`
	Token     string `json:"token"`
}

func validID(s string) bool {
	if len(s) != 36 || s[8] != '-' || s[13] != '-' || s[18] != '-' || s[23] != '-' {
		return false
	}
	_, e := hex.DecodeString(strings.ReplaceAll(s, "-", ""))
	return e == nil && strings.Count(s, "-") == 4
}
func (s Service) List(ctx context.Context, h []byte, c, code, q string, deleted bool, page int) (Page, error) {
	out := Page{Items: []Record{}, Resources: []Resource{}, Page: page, PageSize: 20}
	if page < 1 {
		out.Page = 1
	}
	if out.Page > 100000 {
		out.Page = 100000
	}
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return out, e
	}
	defer tx.Rollback()
	allowed := map[string]bool{}
	var ownerID int64
	for _, sp := range Registry() {
		if sp.Code == "site-media" && c != "school" && c != "academy" {
			continue
		}
		actor, authErr := access.Require(ctx, tx, h, c, sp.Permission)
		e = authErr
		if e == nil {
			ownerID = actor.ID
			out.Resources = append(out.Resources, Resource{sp.Code, sp.Label})
			allowed[sp.Code] = true
		} else if !errors.Is(e, access.Denied) {
			return out, e
		}
	}
	if len(out.Resources) == 0 {
		return out, access.Denied
	}
	if code == "" {
		code = out.Resources[0].Code
	}
	sp, ok := find(code)
	if !ok {
		return out, Missing
	}
	if !allowed[code] {
		return out, access.Denied
	}
	sp = privateBankSpec(sp, ownerID)
	filter := " FROM " + pq.QuoteIdentifier(sp.Table) + " r WHERE " + sp.Scope + " AND (r.deleted_at IS NOT NULL)=$2 AND ($3='' OR strpos(translate(" + sp.Title + "||' '||" + sp.Key + ",'يك','یک'),$3)>0)"
	q = strings.NewReplacer("ي", "ی", "ك", "ک").Replace(strings.TrimSpace(q))
	if len(q) > 500 {
		return out, Invalid
	}
	if e = tx.QueryRowContext(ctx, "SELECT count(*)"+filter, c, deleted, q).Scan(&out.Total); e != nil {
		return out, e
	}
	lastPage := (out.Total + out.PageSize - 1) / out.PageSize
	if lastPage < 1 {
		lastPage = 1
	}
	if out.Page > lastPage {
		out.Page = lastPage
	}
	rows, e := tx.QueryContext(ctx, "SELECT "+sp.Key+","+sp.Title+",coalesce(r.deleted_at::text,'')"+filter+" ORDER BY "+sp.Title+","+sp.Key+" LIMIT 20 OFFSET $4", c, deleted, q, (out.Page-1)*20)
	if e != nil {
		return out, e
	}
	defer rows.Close()
	for rows.Next() {
		v := Record{Resource: code, Label: sp.Label}
		if e = rows.Scan(&v.Key, &v.Title, &v.DeletedAt); e != nil {
			return out, e
		}
		out.Items = append(out.Items, v)
	}
	return out, rows.Err()
}
func (s Service) Preview(ctx context.Context, h []byte, c, code, key, action string) (Preview, error) {
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return Preview{}, e
	}
	defer tx.Rollback()
	sp, ok := find(code)
	if !ok {
		return Preview{}, Missing
	}
	a, e := access.Require(ctx, tx, h, c, sp.Permission)
	if e != nil {
		return Preview{}, e
	}
	return inspect(ctx, tx, privateBankSpec(sp, a.ID), c, key, action, a, false)
}
func (s Service) Apply(ctx context.Context, h []byte, c, code, key, action string, cmd Command) (result error) {
	defer func() { result = dbError(result) }()
	if !validID(cmd.RequestID) || len(cmd.Token) != 64 || (action != "delete" && action != "restore") {
		return Invalid
	}
	sp, ok := find(code)
	if !ok {
		return Missing
	}
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return e
	}
	defer tx.Rollback()
	// Same lock order as membership edits; prevents concurrent last-admin removal.
	if _, e = tx.ExecContext(ctx, "SELECT pg_advisory_xact_lock(hashtext($1))", "arezo.members."+c); e != nil {
		return e
	}
	a, e := access.Require(ctx, tx, h, c, sp.Permission)
	if e != nil {
		return e
	}
	sp = privateBankSpec(sp, a.ID)
	if _, e = tx.ExecContext(ctx, "SELECT pg_advisory_xact_lock(hashtext($1))", fmt.Sprintf("delete:%s:%d:%s", c, a.ID, cmd.RequestID)); e != nil {
		return e
	}
	var priorCode, priorKey, priorAction string
	e = tx.QueryRowContext(ctx, "SELECT resource,record_key,action FROM deletion_events WHERE center=$1 AND actor_id=$2 AND request_id=$3", c, a.ID, cmd.RequestID).Scan(&priorCode, &priorKey, &priorAction)
	if e == nil {
		if priorCode != code || priorKey != key || priorAction != action {
			return Conflict
		}
		return nil
	}
	if !errors.Is(e, sql.ErrNoRows) {
		return e
	}
	if _, e = tx.ExecContext(ctx, "SELECT set_config('arezo.actor',$1,true),set_config('arezo.deletion_action',$2,true)", a.Username, action); e != nil {
		return e
	}
	if code == "groups" {
		if _, e = tx.ExecContext(ctx, "SELECT revision FROM center_policies WHERE center=$1 FOR UPDATE", c); e != nil {
			return e
		}
	}
	// A period edit and deletion must invalidate the containing year's edit form.
	if code == "periods" {
		if _, e = tx.ExecContext(ctx, "SELECT y.id FROM education_years y JOIN education_periods p ON p.center=y.center AND p.year_id=y.id WHERE p.center=$1 AND p.id::text=$2 FOR UPDATE OF y", c, key); e != nil {
			return e
		}
	}
	v, e := inspect(ctx, tx, sp, c, key, action, a, true)
	if e != nil {
		return e
	}
	if v.Token != cmd.Token {
		return Conflict
	}
	if !v.Allowed {
		return RuleError{strings.Join(v.Blockers, "؛ ")}
	}
	if code == "exams" && action == "restore" {
		var pub bool
		e = tx.QueryRowContext(ctx, "SELECT published_at IS NOT NULL FROM exams WHERE center=$1 AND id::text=$2", c, key).Scan(&pub)
		if e != nil {
			return e
		}
		if pub {
			if _, e = access.Require(ctx, tx, h, c, "exams.publish"); e != nil {
				return e
			}
		}
	}
	set := "deleted_at=now()"
	if action == "restore" {
		set = "deleted_at=NULL"
	}
	if sp.Active {
		set += ",active=false"
	}
	if sp.Revision {
		set += ",revision=r.revision+1"
	}
	_, e = tx.ExecContext(ctx, "UPDATE "+pq.QuoteIdentifier(sp.Table)+" r SET "+set+" WHERE "+sp.Scope+" AND "+sp.Key+"=$2", c, key)
	if e != nil {
		return dbError(e)
	}
	if code == "members" {
		_, e = tx.ExecContext(ctx, "DELETE FROM sessions WHERE center=$1 AND account_id=(SELECT account_id FROM memberships WHERE center=$1 AND username=$2)", c, key)
	}
	if code == "invitations" {
		_, e = tx.ExecContext(ctx, "UPDATE otp_requests SET used=true WHERE center=$1 AND mobile=$2 AND purpose='activate' AND NOT used", c, key)
	}
	if code == "groups" || code == "members" {
		_, e = tx.ExecContext(ctx, "UPDATE center_policies SET revision=revision+1 WHERE center=$1", c)
	}
	if code == "periods" {
		_, e = tx.ExecContext(ctx, "UPDATE education_years SET revision=revision+1 WHERE center=$1 AND id=(SELECT year_id FROM education_periods WHERE center=$1 AND id::text=$2)", c, key)
	}
	if e != nil {
		return e
	}
	if code == "class-memberships" || code == "unit-selections" {
		table := "student_class_memberships"
		if code == "unit-selections" {
			table = "student_unit_selections"
		}
		if _, e = tx.ExecContext(ctx, "UPDATE student_enrollments SET revision=revision+1 WHERE center=$1 AND id=(SELECT enrollment_id FROM "+table+" WHERE center=$1 AND id::text=$2)", c, key); e != nil {
			return e
		}
	}
	_, e = tx.ExecContext(ctx, "INSERT INTO deletion_events(center,actor_id,request_id,resource,record_key,action,title) VALUES($1,$2,$3,$4,$5,$6,$7)", c, a.ID, cmd.RequestID, code, key, action, v.Title)
	if e != nil {
		return e
	}
	return tx.Commit()
}
func dbError(e error) error {
	var pg *pq.Error
	if errors.As(e, &pg) && pg.Code.Class() == "40" {
		return Conflict
	}
	if errors.As(e, &pg) && pg.Code.Class() == "23" {
		return RuleError{"رکورد وابسته حذف شده یا این شناسه همچنان رزرو است. ابتدا وابستگی را بازیابی و اطلاعات را بازخوانی کنید."}
	}
	return e
}
func inspect(ctx context.Context, tx *sql.Tx, sp Spec, c, key, action string, a access.Actor, lock bool) (Preview, error) {
	v := Preview{Record: Record{Resource: sp.Code, Label: sp.Label, Key: key}, Blockers: []string{}, Effects: []string{"شناسه و سوابق تغییرات نگهداری می‌شوند؛ حذف دائمی انجام نمی‌شود."}}
	if len(key) > 200 || key == "" || (action != "delete" && action != "restore") {
		return v, Invalid
	}
	suffix := ""
	if lock {
		suffix = " FOR UPDATE OF r"
	}
	var version string
	e := tx.QueryRowContext(ctx, "SELECT "+sp.Title+",coalesce(r.deleted_at::text,''),r.xmin::text FROM "+pq.QuoteIdentifier(sp.Table)+" r WHERE "+sp.Scope+" AND "+sp.Key+"=$2"+suffix, c, key).Scan(&v.Title, &v.DeletedAt, &version)
	if errors.Is(e, sql.ErrNoRows) {
		return v, Missing
	}
	if e != nil {
		return v, e
	}
	if sp.Code == "catalog" || sp.Code == "resource-definitions" {
		var kind string
		if e = tx.QueryRowContext(ctx, "SELECT kind FROM "+pq.QuoteIdentifier(sp.Table)+" r WHERE "+sp.Scope+" AND "+sp.Key+"=$2", c, key).Scan(&kind); e != nil {
			return v, e
		}
		labels := map[string]string{"track": "رشتهٔ تحصیلی", "grade": "پایهٔ تحصیلی", "course": "درس", "topic": "تعریف قدیمی مبحث", "equipment": "تجهیز", "space-type": "نوع فضا"}
		if label, ok := labels[kind]; ok {
			v.Label = label
		}
	}
	if (action == "delete" && v.DeletedAt != "") || (action == "restore" && v.DeletedAt == "") {
		v.Blockers = append(v.Blockers, "وضعیت رکورد تغییر کرده است؛ فهرست را بازخوانی کنید.")
	}
	if sp.Active {
		v.Effects = append(v.Effects, "پس از بازیابی، رکورد غیرفعال می‌ماند تا دوباره بررسی و فعال شود.")
	}
	if action == "delete" {
		if e = dependencies(ctx, tx, sp, c, key, &v); e != nil {
			return v, e
		}
		switch sp.Code {
		case "members":
			if key == a.Username {
				v.Blockers = append(v.Blockers, "نمی‌توانید عضویت فعلی خودتان را حذف کنید.")
			}
			var last bool
			e = tx.QueryRowContext(ctx, `SELECT m.role='admin' AND m.active AND (SELECT count(*) FROM memberships WHERE center=$1 AND role='admin' AND active AND deleted_at IS NULL)<=1 FROM memberships m JOIN accounts a ON a.id=m.account_id WHERE m.center=$1 AND a.username=$2`, c, key).Scan(&last)
			if e != nil {
				return v, e
			}
			if last {
				v.Blockers = append(v.Blockers, "حذف آخرین مدیر فعال مرکز مجاز نیست.")
			}
			v.Effects = append(v.Effects, "ورود و نشست‌های این عضویت قطع می‌شود؛ حساب و عضویت در مراکز دیگر حفظ می‌شود.")
		case "question-images", "site-media":
			var used bool
			if sp.Code == "question-images" {
				e = tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT FROM question_versions WHERE center=$1 AND content->>'imageId'=$2) OR EXISTS(SELECT FROM exam_questions WHERE center=$1 AND (content->>'imageId'=$2 OR content->'reference'->>'imageId'=$2)) OR EXISTS(SELECT FROM question_reference_versions WHERE center=$1 AND image_id::text=$2)`, c, key).Scan(&used)
			} else {
				e = tx.QueryRowContext(ctx, `SELECT ($1::text='school' AND (EXISTS(SELECT FROM site_content WHERE strpos(draft::text,$2)>0 OR strpos(published::text,$2)>0) OR EXISTS(SELECT FROM site_content_history WHERE strpos(payload::text,$2)>0))) OR EXISTS(SELECT FROM site_center_content WHERE center=$1 AND (strpos(draft::text,$2)>0 OR strpos(published::text,$2)>0)) OR EXISTS(SELECT FROM site_center_content_history WHERE center=$1 AND strpos(payload::text,$2)>0)`, c, key).Scan(&used)
			}
			if e != nil {
				return v, e
			}
			if used {
				v.Blockers = append(v.Blockers, "این فایل در محتوا یا نسخه‌های تاریخی استفاده شده است و برای حفظ نمایش آن‌ها قابل حذف نیست.")
			}
		case "question-references":
			v.Effects = append(v.Effects, "مرجع از انتخاب‌های جدید خارج می‌شود؛ نسخه‌ها و تصویر سؤال‌های قبلی حفظ می‌شوند.")
		case "questions":
			var drafts int
			e = tx.QueryRowContext(ctx, "SELECT count(*) FROM exams WHERE center=$1 AND deleted_at IS NULL AND published_at IS NULL AND EXISTS(SELECT FROM jsonb_array_elements(content->'questions') q WHERE q->>'id'=$2)", c, key).Scan(&drafts)
			if e != nil {
				return v, e
			}
			if drafts > 0 {
				v.Blockers = append(v.Blockers, fmt.Sprintf("این سؤال در %d پیش‌نویس آزمون استفاده شده است؛ ابتدا آن را از پیش‌نویس بردارید.", drafts))
			}
			v.Effects = append(v.Effects, "سؤال از بانک و انتخاب‌های جدید خارج می‌شود. نسخهٔ سؤال در آزمون‌های موجود نگهداری می‌شود.")
		case "exams":
			v.Effects = append(v.Effects, "آزمون از فهرست و دسترسی داوطلبان خارج می‌شود؛ ساختار و سابقهٔ انتشار حفظ می‌شود.")
		case "invitations":
			v.Effects = append(v.Effects, "فعال‌سازی حساب با این دعوت و کدهای قبلی متوقف می‌شود.")
		case "calendar-blackouts":
			v.Effects = append(v.Effects, "این محدودیت از بررسی‌های جدید تقویم خارج می‌شود. بازیابی غیرفعال است و نیاز به بررسی و فعال‌سازی دوباره دارد.")
		case "guardian-links":
			v.Effects = append(v.Effects, "دسترسی این ولی به اطلاعات همین هنرجو متوقف می‌شود؛ ارتباط سایر اولیا و فرزندان تغییر نمی‌کند.")
		case "groups":
			v.Effects = append(v.Effects, "دسترسی‌های حاصل از این گروه متوقف می‌شود. اعضا و قواعد گروه برای بازیابی نگهداری می‌شوند.")
		}
	} else {
		if sp.Permission == "enrollment.delete" {
			if guard := enrollment.ValidateRestore(ctx, tx, c, sp.Code, key, lock); guard != nil {
				v.Blockers = append(v.Blockers, "بازیابی با وضعیت فعلی سازگار نیست؛ ظرفیت، عضویت کلاس و بازه‌های مرتبط را بررسی کنید.")
			}
		}
		if e = restoreDependencies(ctx, tx, sp, c, key, &v); e != nil {
			return v, e
		}
		v.Effects = append(v.Effects, "رکورد با همان شناسه و ارتباط‌های قبلی بازیابی می‌شود. وابستگی‌های حذف‌شده باید ابتدا بازیابی شوند.")
		if sp.Code == "exams" {
			v.Effects = append(v.Effects, "بازیابی آزمون منتشرشده، دسترسی داوطلبان را برمی‌گرداند و اختیار انتشار آزمون لازم دارد.")
		}
	}
	if sp.Code == "roles" {
		var builtin bool
		e = tx.QueryRowContext(ctx, "SELECT center IS NULL FROM roles WHERE code=$1", key).Scan(&builtin)
		if e != nil {
			return v, e
		}
		if builtin {
			v.Blockers = append(v.Blockers, "نقش پایهٔ سامانه قابل حذف نیست؛ نقش سفارشی تعریف کنید.")
		}
	}
	if action == "restore" && sp.Code == "invitations" {
		var expired bool
		e = tx.QueryRowContext(ctx, "SELECT expires<=now() FROM mobile_invitations WHERE center=$1 AND mobile=$2", c, key).Scan(&expired)
		if e != nil {
			return v, e
		}
		if expired {
			v.Blockers = append(v.Blockers, "دعوت منقضی شده است و قابل بازیابی نیست.")
		}
	}
	v.Allowed = len(v.Blockers) == 0
	sum := sha256.Sum256([]byte(sp.Code + ":" + key + ":" + action + ":" + version + ":" + strings.Join(v.Blockers, "|") + ":" + strings.Join(v.Effects, "|")))
	v.Token = hex.EncodeToString(sum[:])
	return v, nil
}

// A center administrator has no ownership bypass for another author's bank.
func privateBankSpec(sp Spec, actor int64) Spec {
	switch sp.Code {
	case "questions", "question-references":
		sp.Scope += fmt.Sprintf(" AND r.author_id=%d", actor)
	case "question-images":
		sp.Scope += fmt.Sprintf(" AND r.owner_id=%d", actor)
	}
	return sp
}
