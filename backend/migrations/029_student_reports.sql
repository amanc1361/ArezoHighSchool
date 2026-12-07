INSERT INTO permissions(code,title,category,scope,implemented) VALUES
 ('reports.view','مشاهدهٔ گزارش فردی هنرجویان مرکز','گزارش آموزشی','center',true),
 ('reports.assigned','گزارش هنرجویان در درس‌های تخصیص‌یافتهٔ خود','گزارش آموزشی','assigned',true),
 ('reports.export','دریافت خروجی گزارش در محدودهٔ دسترسی','گزارش آموزشی','assigned',true),
 ('reports.mine','مشاهدهٔ گزارش حضور و نتایج منتشرشدهٔ خود','گزارش آموزشی','assigned',true) ON CONFLICT(code) DO UPDATE SET title=EXCLUDED.title,category=EXCLUDED.category,scope=EXCLUDED.scope,implemented=true;
INSERT INTO role_permissions SELECT 'admin',code FROM permissions WHERE code IN('reports.view','reports.assigned','reports.mine','reports.export') ON CONFLICT DO NOTHING;
INSERT INTO role_permissions(role,permission) VALUES('teacher','reports.assigned'),('teacher','reports.export'),('student','reports.mine') ON CONFLICT DO NOTHING;
ALTER TABLE guardian_links ADD COLUMN view_attendance boolean NOT NULL DEFAULT false,ADD COLUMN view_learning boolean NOT NULL DEFAULT false;
DO $$ DECLARE constraint_name text; BEGIN
 FOR constraint_name IN SELECT conname FROM pg_constraint WHERE conrelid='guardian_links'::regclass AND contype='c' AND pg_get_constraintdef(oid) LIKE '%view_enrollment%'
 LOOP EXECUTE format('ALTER TABLE guardian_links DROP CONSTRAINT %I',constraint_name);END LOOP;
END $$;
ALTER TABLE guardian_links ADD CONSTRAINT guardian_scope_required CHECK(NOT active OR view_enrollment OR view_classes OR view_units OR view_attendance OR view_learning);
CREATE INDEX published_student_report ON calendar_published_students(center,account_id,session_id);
CREATE INDEX learning_student_report ON learning_audience(center,account_id,activity_id);
