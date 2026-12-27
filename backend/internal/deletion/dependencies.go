package deletion

import (
	"context"
	"database/sql"
	"fmt"
	"github.com/lib/pq"
)

// Inspect the actual foreign keys, including composite center/year constraints.
// Owned detail rows are retained with their parent. Other live records block deletion.
func dependencies(ctx context.Context, tx *sql.Tx, sp Spec, c, key string, v *Preview) error {
	rows, e := tx.QueryContext(ctx, `SELECT cl.relname,string_agg(format('d.%I=r.%I',ca.attname,pa.attname),' AND ' ORDER BY k.ord),
 EXISTS(SELECT FROM pg_attribute a WHERE a.attrelid=cl.oid AND a.attname='deleted_at' AND NOT a.attisdropped)
 FROM pg_constraint f JOIN pg_class cl ON cl.oid=f.conrelid
 CROSS JOIN LATERAL unnest(f.conkey,f.confkey) WITH ORDINALITY k(child,parent,ord)
 JOIN pg_attribute ca ON ca.attrelid=f.conrelid AND ca.attnum=k.child
 JOIN pg_attribute pa ON pa.attrelid=f.confrelid AND pa.attnum=k.parent
 WHERE f.contype='f' AND f.confrelid=$1::regclass GROUP BY f.oid,cl.oid,cl.relname ORDER BY cl.relname,f.oid`, sp.Table)
	if e != nil {
		return e
	}
	type ref struct {
		table, join string
		deleted     bool
	}
	refs := []ref{}
	for rows.Next() {
		var r ref
		if e = rows.Scan(&r.table, &r.join, &r.deleted); e != nil {
			rows.Close()
			return e
		}
		refs = append(refs, r)
	}
	e = rows.Err()
	rows.Close()
	if e != nil {
		return e
	}
	grouped := []ref{}
	indices := map[string]int{}
	for _, r := range refs {
		if index, ok := indices[r.table]; ok {
			grouped[index].join = "(" + grouped[index].join + ") OR (" + r.join + ")"
		} else {
			indices[r.table] = len(grouped)
			grouped = append(grouped, r)
		}
	}
	for _, r := range grouped {
		if sp.Ignore[r.table] {
			continue
		}
		condition := ""
		if r.deleted {
			condition = " AND d.deleted_at IS NULL"
		}
		switch r.table {
		case "learning_activities":
			condition += ` AND d.state NOT IN('deleted','cancelled')`
		case "calendar_publications":
			condition += ` AND EXISTS(SELECT FROM calendar_published_sessions s WHERE s.center=d.center AND s.publication_id=d.id AND s.state='scheduled')`
		case "calendar_published_sessions":
			condition += ` AND d.state='scheduled'`
		case "calendar_published_instructors":
			condition += ` AND EXISTS(SELECT FROM calendar_published_sessions s WHERE s.center=d.center AND s.id=d.session_id AND s.state='scheduled')`
		case "calendar_weekly_classes", "calendar_weekly_entries", "calendar_weekly_instructors", "calendar_weekly_goals":
			condition += ` AND EXISTS(SELECT FROM calendar_weekly_plans w WHERE w.center=d.center AND w.id=d.plan_id AND w.deleted_at IS NULL)`
		case "calendar_session_draft_instructors":
			condition += ` AND EXISTS(SELECT FROM calendar_session_drafts s WHERE s.center=d.center AND s.id=d.draft_id AND s.deleted_at IS NULL)`
		case "education_offering_instructors", "education_offering_equipment":
			condition += ` AND EXISTS(SELECT FROM education_offerings o WHERE o.center=d.center AND o.id=d.offering_id AND o.deleted_at IS NULL)`
		case "education_space_equipment":
			condition += ` AND EXISTS(SELECT FROM education_spaces s WHERE s.center=d.center AND s.id=d.space_id AND s.deleted_at IS NULL)`
		case "education_instructor_courses":
			condition += ` AND EXISTS(SELECT FROM education_instructors i WHERE i.center=d.center AND i.id=d.instructor_id AND i.deleted_at IS NULL)`
		}
		var count int
		e = tx.QueryRowContext(ctx, "SELECT count(*) FROM "+pq.QuoteIdentifier(r.table)+" d JOIN "+pq.QuoteIdentifier(sp.Table)+" r ON ("+r.join+") WHERE "+sp.Scope+" AND "+sp.Key+"=$2"+condition, c, key).Scan(&count)
		if e != nil {
			return e
		}
		if count > 0 {
			v.Blockers = append(v.Blockers, fmt.Sprintf("%d رکورد وابسته در «%s» وجود دارد؛ ابتدا وابستگی‌ها را حذف یا جابه‌جا کنید.", count, label(r.table)))
		}
	}
	return nil
}

func restoreDependencies(ctx context.Context, tx *sql.Tx, sp Spec, c, key string, v *Preview) error {
	rows, e := tx.QueryContext(ctx, `SELECT p.relname,string_agg(format('p.%I=r.%I',pa.attname,ca.attname),' AND ' ORDER BY k.ord)
 FROM pg_constraint f JOIN pg_class p ON p.oid=f.confrelid
 CROSS JOIN LATERAL unnest(f.conkey,f.confkey) WITH ORDINALITY k(child,parent,ord)
 JOIN pg_attribute ca ON ca.attrelid=f.conrelid AND ca.attnum=k.child
 JOIN pg_attribute pa ON pa.attrelid=f.confrelid AND pa.attnum=k.parent
 WHERE f.contype='f' AND f.conrelid=$1::regclass AND EXISTS(SELECT FROM pg_attribute a WHERE a.attrelid=f.confrelid AND a.attname='deleted_at' AND NOT a.attisdropped)
 GROUP BY f.oid,p.relname ORDER BY p.relname,f.oid`, sp.Table)
	if e != nil {
		return e
	}
	type ref struct{ table, join string }
	refs := []ref{}
	for rows.Next() {
		var r ref
		if e = rows.Scan(&r.table, &r.join); e != nil {
			rows.Close()
			return e
		}
		refs = append(refs, r)
	}
	e = rows.Err()
	rows.Close()
	if e != nil {
		return e
	}
	for _, r := range refs {
		var dead bool
		e = tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT FROM "+pq.QuoteIdentifier(sp.Table)+" r JOIN "+pq.QuoteIdentifier(r.table)+" p ON "+r.join+" WHERE "+sp.Scope+" AND "+sp.Key+"=$2 AND p.deleted_at IS NOT NULL)", c, key).Scan(&dead)
		if e != nil {
			return e
		}
		if dead {
			v.Blockers = append(v.Blockers, "ابتدا رکورد مرتبط در «"+label(r.table)+"» را بازیابی کنید.")
		}
	}
	if sp.Code == "bell-patterns" {
		var outside bool
		if e = tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT FROM calendar_bell_patterns b JOIN education_periods p ON p.center=b.center AND p.id=b.period_id JOIN education_years y ON y.center=b.center AND y.id=b.year_id WHERE b.center=$1 AND b.id::text=$2 AND (b.starts_on<greatest(p.starts_on,y.starts_on) OR b.ends_on>least(p.ends_on,y.ends_on)))`, c, key).Scan(&outside); e != nil {
			return e
		}
		if outside {
			v.Blockers = append(v.Blockers, "بازهٔ الگو بیرون از سال یا دورهٔ فعلی است؛ ابتدا بازهٔ مرجع را اصلاح کنید.")
		}
	}
	checks := map[string]string{
		"weekly-plans":   `SELECT EXISTS(SELECT FROM calendar_weekly_classes x JOIN education_classes k ON k.center=x.center AND k.id=x.class_id WHERE x.center=$1 AND x.plan_id::text=$2 AND k.deleted_at IS NOT NULL) OR EXISTS(SELECT FROM calendar_weekly_entries x JOIN education_offerings o ON o.center=x.center AND o.id=x.offering_id JOIN education_spaces s ON s.center=x.center AND s.id=x.space_id WHERE x.center=$1 AND x.plan_id::text=$2 AND (o.deleted_at IS NOT NULL OR s.deleted_at IS NOT NULL)) OR EXISTS(SELECT FROM calendar_weekly_instructors x JOIN education_instructors i ON i.center=x.center AND i.id=x.instructor_id WHERE x.center=$1 AND x.plan_id::text=$2 AND i.deleted_at IS NOT NULL) OR EXISTS(SELECT FROM calendar_weekly_goals x JOIN education_offerings o ON o.center=x.center AND o.id=x.offering_id WHERE x.center=$1 AND x.plan_id::text=$2 AND o.deleted_at IS NOT NULL)`,
		"session-drafts": `SELECT EXISTS(SELECT FROM calendar_session_draft_instructors di JOIN education_instructors i ON i.center=di.center AND i.id=di.instructor_id WHERE di.center=$1 AND di.draft_id::text=$2 AND i.deleted_at IS NOT NULL)`,
		"spaces":         `SELECT EXISTS(SELECT FROM education_space_equipment x JOIN education_resource_definitions d ON d.center=x.center AND d.id=x.equipment_id WHERE x.center=$1 AND x.space_id::text=$2 AND d.deleted_at IS NOT NULL)`,
		"instructors":    `SELECT EXISTS(SELECT FROM education_instructor_courses x JOIN education_catalog d ON d.center=x.center AND d.id=x.course_id WHERE x.center=$1 AND x.instructor_id::text=$2 AND d.deleted_at IS NOT NULL)`,
		"offerings":      `SELECT EXISTS(SELECT FROM education_offering_instructors x JOIN education_instructors d ON d.center=x.center AND d.id=x.instructor_id WHERE x.center=$1 AND x.offering_id::text=$2 AND d.deleted_at IS NOT NULL) OR EXISTS(SELECT FROM education_offering_equipment x JOIN education_resource_definitions d ON d.center=x.center AND d.id=x.equipment_id WHERE x.center=$1 AND x.offering_id::text=$2 AND d.deleted_at IS NOT NULL)`,
		"exams":          `SELECT EXISTS(SELECT FROM exams e CROSS JOIN LATERAL jsonb_array_elements(e.content->'questions') x JOIN questions q ON q.center=e.center AND q.id::text=(x->>'id') WHERE e.center=$1 AND e.id::text=$2 AND e.published_at IS NULL AND q.deleted_at IS NOT NULL)`,
		"invitations":    `SELECT EXISTS(SELECT FROM mobile_invitations i JOIN memberships m ON m.center=i.center JOIN accounts a ON a.id=m.account_id AND (a.mobile=i.mobile OR m.username=i.username) WHERE i.center=$1 AND i.mobile=$2)`,
	}
	if query, ok := checks[sp.Code]; ok {
		var dead bool
		if e = tx.QueryRowContext(ctx, query, c, key).Scan(&dead); e != nil {
			return e
		}
		if dead {
			message := "ابتدا درس، مدرس یا تجهیز حذف‌شدهٔ مرتبط با این رکورد را بازیابی کنید."
			if sp.Code == "exams" {
				message = "ابتدا سؤال‌های حذف‌شدهٔ این پیش‌نویس را بازیابی کنید."
			}
			if sp.Code == "invitations" {
				message = "برای شماره موبایل یا نام کاربری این دعوت، حساب ساخته شده است؛ دعوت قابل بازیابی نیست."
			}
			v.Blockers = append(v.Blockers, message)
		}
	}
	return nil
}
