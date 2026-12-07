INSERT INTO permissions(code,title,category,scope,implemented) VALUES
 ('calendar.weekly.view','مشاهدهٔ جدول هفتگی','تقویم','center',true),
 ('calendar.weekly.manage','مدیریت جدول هفتگی','تقویم','center',true),
 ('calendar.weekly.delete','حذف و بازیابی طرح هفتگی','تقویم','center',true);
INSERT INTO role_permissions SELECT 'admin',code FROM permissions WHERE code LIKE 'calendar.weekly.%';
CREATE TABLE calendar_weekly_plans(
 center text NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),year_id uuid NOT NULL,pattern_id uuid NOT NULL,period_id uuid NOT NULL,
 title text NOT NULL CHECK(btrim(title)<>''),pattern_snapshot jsonb NOT NULL,
 active boolean NOT NULL DEFAULT true,revision integer NOT NULL DEFAULT 1,deleted_at timestamptz,
 PRIMARY KEY(center,id),UNIQUE(center,id,year_id),FOREIGN KEY(center,year_id) REFERENCES education_years(center,id),
 FOREIGN KEY(center,pattern_id) REFERENCES calendar_bell_patterns(center,id),FOREIGN KEY(center,period_id,year_id) REFERENCES education_periods(center,id,year_id)
);
CREATE TABLE calendar_weekly_classes(center text NOT NULL,plan_id uuid NOT NULL,year_id uuid NOT NULL,class_id uuid NOT NULL,
 PRIMARY KEY(center,plan_id,class_id),FOREIGN KEY(center,plan_id,year_id) REFERENCES calendar_weekly_plans(center,id,year_id),FOREIGN KEY(center,class_id,year_id) REFERENCES education_classes(center,id,year_id));
CREATE TABLE calendar_weekly_entries(center text NOT NULL,id uuid NOT NULL,plan_id uuid NOT NULL,year_id uuid NOT NULL,class_id uuid NOT NULL,offering_id uuid NOT NULL,space_id uuid NOT NULL,slot_ids uuid[] NOT NULL CHECK(cardinality(slot_ids) BETWEEN 1 AND 32),lesson_kind text NOT NULL CHECK(lesson_kind IN('theory','practical')),note text NOT NULL,
 PRIMARY KEY(center,plan_id,id),UNIQUE(center,plan_id,id,year_id),FOREIGN KEY(center,plan_id,year_id) REFERENCES calendar_weekly_plans(center,id,year_id),FOREIGN KEY(center,plan_id,class_id) REFERENCES calendar_weekly_classes(center,plan_id,class_id),FOREIGN KEY(center,offering_id,year_id) REFERENCES education_offerings(center,id,year_id),FOREIGN KEY(center,space_id) REFERENCES education_spaces(center,id));
CREATE TABLE calendar_weekly_instructors(center text NOT NULL,plan_id uuid NOT NULL,entry_id uuid NOT NULL,year_id uuid NOT NULL,instructor_id uuid NOT NULL,
 PRIMARY KEY(center,plan_id,entry_id,instructor_id),FOREIGN KEY(center,plan_id,entry_id,year_id) REFERENCES calendar_weekly_entries(center,plan_id,id,year_id),FOREIGN KEY(center,instructor_id,year_id) REFERENCES education_instructors(center,id,year_id));
CREATE TABLE calendar_weekly_goals(center text NOT NULL,plan_id uuid NOT NULL,year_id uuid NOT NULL,offering_id uuid NOT NULL,minutes integer NOT NULL CHECK(minutes BETWEEN 1 AND 10080),PRIMARY KEY(center,plan_id,offering_id),FOREIGN KEY(center,plan_id,year_id) REFERENCES calendar_weekly_plans(center,id,year_id),FOREIGN KEY(center,offering_id,year_id) REFERENCES education_offerings(center,id,year_id));
CREATE INDEX calendar_weekly_year ON calendar_weekly_plans(center,year_id) WHERE deleted_at IS NULL;
CREATE TABLE calendar_weekly_commands(center text NOT NULL,actor_id bigint NOT NULL REFERENCES accounts,request_id uuid NOT NULL,fingerprint bytea NOT NULL,record_id uuid NOT NULL,PRIMARY KEY(center,actor_id,request_id),FOREIGN KEY(center,record_id) REFERENCES calendar_weekly_plans(center,id));
CREATE TABLE calendar_weekly_events(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,center text NOT NULL,record_id uuid NOT NULL,actor_id bigint NOT NULL REFERENCES accounts,reason text NOT NULL,before_state jsonb,after_state jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),FOREIGN KEY(center,record_id) REFERENCES calendar_weekly_plans(center,id));
DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['calendar_weekly_plans','calendar_weekly_classes','calendar_weekly_entries','calendar_weekly_instructors','calendar_weekly_goals'] LOOP EXECUTE format('CREATE TRIGGER live_references BEFORE INSERT OR UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION validate_live_references()',t);END LOOP;END $$;
CREATE TRIGGER protect_deleted BEFORE UPDATE ON calendar_weekly_plans FOR EACH ROW EXECUTE FUNCTION protect_deleted_record();
