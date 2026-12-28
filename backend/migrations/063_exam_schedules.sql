-- Exam timetable (برنامه امتحانات): one row per scheduled exam sitting.
-- class_label is free text (grade/class as printed); it may be picked from
-- education_classes in the UI but is not a foreign key, so a printed
-- programme stays valid if classes are later renamed or removed.
INSERT INTO permissions(code,title,category,scope,implemented) VALUES
 ('exams.schedule.view','مشاهدهٔ برنامهٔ امتحانات','آزمون','center',true),
 ('exams.schedule.manage','تنظیم برنامهٔ امتحانات','آزمون','center',true)
ON CONFLICT(code) DO UPDATE SET title=EXCLUDED.title,category=EXCLUDED.category,scope=EXCLUDED.scope,implemented=true;

-- Manager (admin) and deputy manage; teacher, student and guardian view.
INSERT INTO role_permissions(role,permission)
SELECT r.code,p.code FROM (VALUES
 ('admin','exams.schedule.view'),('admin','exams.schedule.manage'),
 ('deputy','exams.schedule.view'),('deputy','exams.schedule.manage'),
 ('teacher','exams.schedule.view'),
 ('student','exams.schedule.view'),
 ('guardian','exams.schedule.view')
) AS r(code,permission) JOIN permissions p ON p.code=r.permission
JOIN roles role ON role.code=r.code AND role.deleted_at IS NULL
ON CONFLICT DO NOTHING;

CREATE TABLE exam_schedules (
 center text NOT NULL REFERENCES centers,
 id uuid NOT NULL DEFAULT gen_random_uuid(),
 term text NOT NULL CHECK (term IN ('first','second','shahrivar')),
 subject text NOT NULL CHECK (length(btrim(subject)) BETWEEN 1 AND 160),
 class_label text NOT NULL CHECK (length(btrim(class_label)) BETWEEN 1 AND 160),
 exam_date date NOT NULL,
 start_minute integer NOT NULL CHECK (start_minute BETWEEN 0 AND 1439),
 duration integer NOT NULL CHECK (duration BETWEEN 1 AND 600),
 room text NOT NULL DEFAULT '' CHECK (length(room) <= 120),
 note text NOT NULL DEFAULT '' CHECK (length(note) <= 1000),
 created_by bigint NOT NULL REFERENCES accounts,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (center,id),
 CHECK (start_minute + duration <= 1440)
);
CREATE INDEX exam_schedules_term_date ON exam_schedules(center,term,exam_date,start_minute);
CREATE INDEX exam_schedules_class ON exam_schedules(center,class_label,exam_date);
