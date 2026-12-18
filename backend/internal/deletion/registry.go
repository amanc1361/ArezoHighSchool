// Package deletion owns the common, reversible deletion workflow. Registry entries
// are application code, never client-supplied table names or SQL expressions.
package deletion

import "strings"

type Spec struct {
	Code, Label, Table, Key, Title, Permission, Scope string
	Active, Revision                                  bool
	Ignore                                            map[string]bool
}

func ignored(names ...string) map[string]bool {
	v := map[string]bool{}
	for _, s := range names {
		v[s] = true
	}
	return v
}
func Registry() []Spec {
	edu := func(code, label, table string, active, revision bool) Spec {
		return Spec{Code: code, Label: label, Table: table, Key: "r.id::text", Title: "r.title", Permission: "education.delete", Scope: "r.center=$1", Active: active, Revision: revision}
	}
	v := []Spec{
		{Code: "weekly-plans", Label: "طرح هفتگی", Table: "calendar_weekly_plans", Key: "r.id::text", Title: "r.title", Permission: "calendar.weekly.delete", Scope: "r.center=$1", Active: true, Revision: true, Ignore: ignored("calendar_publication_preparations", "calendar_weekly_commands", "calendar_weekly_events", "calendar_weekly_classes", "calendar_weekly_entries", "calendar_weekly_instructors", "calendar_weekly_goals")},
		{Code: "bell-patterns", Label: "الگوی روزها و زنگ‌ها", Table: "calendar_bell_patterns", Key: "r.id::text", Title: "r.title", Permission: "calendar.bells.delete", Scope: "r.center=$1", Active: true, Revision: true, Ignore: ignored("calendar_bell_commands", "calendar_bell_events")},
		{Code: "session-drafts", Label: "پیش‌نویس جلسه", Table: "calendar_session_drafts", Key: "r.id::text", Title: "(SELECT o.title FROM education_offerings o WHERE o.center=r.center AND o.id=r.offering_id)||' · '||r.session_date::text", Permission: "calendar.drafts.delete", Scope: "r.center=$1", Active: true, Revision: true, Ignore: ignored("calendar_session_draft_commands", "calendar_session_draft_events", "calendar_session_draft_instructors")},
		{Code: "calendar-blackouts", Label: "تعطیلی و مسدودی", Table: "calendar_blackouts", Key: "r.id::text", Title: "r.title", Permission: "calendar.constraints.delete", Scope: "r.center=$1", Active: true, Revision: true, Ignore: ignored("calendar_blackout_commands", "calendar_blackout_events")},
		{Code: "guardian-links", Label: "ارتباط ولی و هنرجو", Table: "guardian_links", Key: "r.id::text", Title: "(SELECT g.display_name FROM accounts g WHERE g.id=r.guardian_id)||' ← '||(SELECT s.display_name FROM accounts s WHERE s.id=r.student_id)", Permission: "guardians.delete", Scope: "r.center=$1", Active: true, Revision: true, Ignore: ignored("guardian_commands", "guardian_events")},
		{Code: "enrollments", Label: "ثبت‌نام سالانه", Table: "student_enrollments", Key: "r.id::text", Title: "(SELECT a.display_name FROM accounts a WHERE a.id=r.account_id)||' · '||(SELECT y.title FROM education_years y WHERE y.center=r.center AND y.id=r.year_id)", Permission: "enrollment.delete", Scope: "r.center=$1", Revision: true, Ignore: ignored("enrollment_events")},
		{Code: "class-memberships", Label: "عضویت کلاس", Table: "student_class_memberships", Key: "r.id::text", Title: "(SELECT k.title FROM education_classes k WHERE k.center=r.center AND k.id=r.class_id)", Permission: "enrollment.delete", Scope: "r.center=$1", Revision: true},
		{Code: "unit-selections", Label: "انتخاب واحد", Table: "student_unit_selections", Key: "r.id::text", Title: "(SELECT o.title FROM education_offerings o WHERE o.center=r.center AND o.id=r.offering_id)", Permission: "enrollment.delete", Scope: "r.center=$1", Revision: true},
		edu("catalog", "رشته، پایه و درس", "education_catalog", true, true),
		edu("years", "سال تحصیلی", "education_years", true, true),
		edu("periods", "دورهٔ تحصیلی", "education_periods", false, false),
		edu("curriculum", "تعریف ساعت درس قدیمی", "education_curriculum", true, true),
		edu("instructors", "پروندهٔ سالانهٔ مدرس", "education_instructors", false, true),
		edu("resource-definitions", "نوع فضا و تجهیزات", "education_resource_definitions", true, true),
		edu("spaces", "فضای آموزشی", "education_spaces", true, true),
		edu("classes", "کلاس", "education_classes", true, true),
		edu("offerings", "ارائهٔ درس", "education_offerings", true, true),
		{Code: "question-references", Label: "مرجع مشترک سؤال", Table: "question_references", Key: "r.id::text", Title: "(SELECT title FROM question_reference_versions v WHERE v.center=r.center AND v.reference_id=r.id AND v.version=r.current_version)", Permission: "questions.delete", Scope: "r.center=$1", Revision: true, Ignore: ignored("question_reference_versions")},
		{Code: "questions", Label: "سؤال", Table: "questions", Key: "r.id::text", Title: "coalesce((SELECT v.content->>'prompt' FROM question_versions v WHERE v.center=r.center AND v.question_id=r.id AND v.version=r.current_version),'سؤال')", Permission: "questions.delete", Scope: "r.center=$1", Ignore: ignored("question_versions", "question_sharing_commands")},
		{Code: "question-images", Label: "تصویر سؤال", Table: "question_images", Key: "r.id::text", Title: "'تصویر سؤال · '||left(r.id::text,8)", Permission: "questions.delete", Scope: "r.center=$1"},
		{Code: "exams", Label: "آزمون", Table: "exams", Key: "r.id::text", Title: "r.content->>'title'", Permission: "exams.delete", Scope: "r.center=$1", Revision: true, Ignore: ignored("exam_commands", "exam_questions", "exam_audit", "exam_attempts")},
		{Code: "members", Label: "عضویت در مرکز", Table: "memberships", Key: "(SELECT a.username FROM accounts a WHERE a.id=r.account_id)", Title: "(SELECT a.display_name||' ('||a.username||')' FROM accounts a WHERE a.id=r.account_id)", Permission: "members.delete", Scope: "r.center=$1", Active: true, Revision: true, Ignore: ignored("sessions", "candidate_group_members", "individual_features")},
		{Code: "invitations", Label: "دعوت و حساب فعال‌نشده", Table: "mobile_invitations", Key: "r.mobile", Title: "r.display_name||' ('||r.username||')'", Permission: "members.delete", Scope: "r.center=$1"},
		{Code: "roles", Label: "نقش سفارشی", Table: "roles", Key: "r.code", Title: "r.title", Permission: "roles.delete", Scope: "(r.center=$1 OR r.center IS NULL)", Ignore: ignored("role_history", "role_permissions")},
		{Code: "groups", Label: "گروه داوطلبان", Table: "candidate_groups", Key: "r.id::text", Title: "r.title", Permission: "groups.delete", Scope: "r.center=$1", Ignore: ignored("candidate_group_members", "candidate_group_features")},
		{Code: "site-media", Label: "رسانهٔ سایت مشترک", Table: "site_media", Key: "r.id::text", Title: "'رسانهٔ سایت · '||left(r.id::text,8)", Permission: "site.delete", Scope: "$1::text='school'"},
	}
	for i := range v {
		switch v[i].Code {
		case "curriculum":
			v[i].Title = "(SELECT c.title FROM education_catalog c WHERE c.center=r.center AND c.id=r.course_id)"
		case "instructors":
			v[i].Title = "(SELECT a.display_name FROM accounts a WHERE a.id=r.account_id)||' · '||(SELECT y.title FROM education_years y WHERE y.center=r.center AND y.id=r.year_id)"
			v[i].Ignore = ignored("education_instructor_courses")
		case "spaces":
			v[i].Ignore = ignored("education_space_equipment")
		case "offerings":
			v[i].Ignore = ignored("education_offering_instructors", "education_offering_equipment")
		}
	}
	return v
}
func find(code string) (Spec, bool) {
	for _, s := range Registry() {
		if s.Code == code {
			return s, true
		}
	}
	return Spec{}, false
}
func label(table string) string {
	for _, s := range Registry() {
		if s.Table == table {
			return s.Label
		}
	}
	switch table {
	case "education_offering_instructors", "education_offering_equipment":
		return "ارائهٔ درس"
	case "education_space_equipment":
		return "موجودی فضای آموزشی"
	case "education_instructor_courses":
		return "درس‌های قابل‌تدریس دبیر"
	case "learning_activities":
		return "فعالیت‌های آموزشی فعال"
	case "learning_audience":
		return "مخاطبان فعالیت آموزشی"
	case "learning_reviews":
		return "سوابق ارزیابی آموزشی"
	case "learning_files":
		return "فایل‌های فعالیت آموزشی"
	case "learning_events", "learning_commands":
		return "سوابق عملیات آموزشی"
	case "question_versions":
		return "نسخه‌های سؤال"
	case "mobile_invitations":
		return "دعوت‌های فعال‌نشده"
	}
	return strings.TrimPrefix(table, "education_")
}
