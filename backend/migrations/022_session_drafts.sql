INSERT INTO permissions(code,title,category,scope,implemented) VALUES
 ('calendar.drafts.view','مشاهدهٔ پیش‌نویس جلسات','تقویم','center',true),
 ('calendar.drafts.manage','مدیریت پیش‌نویس جلسات','تقویم','center',true),
 ('calendar.drafts.delete','حذف و بازیابی پیش‌نویس جلسه','تقویم','center',true);
INSERT INTO role_permissions SELECT 'admin',code FROM permissions WHERE code LIKE 'calendar.drafts.%';
CREATE TABLE calendar_session_drafts(
 center text NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),year_id uuid NOT NULL,offering_id uuid NOT NULL,space_id uuid NOT NULL,
 session_date date NOT NULL,start_minute integer NOT NULL,end_minute integer NOT NULL,
 lesson_kind text NOT NULL CHECK(lesson_kind IN('theory','practical')),note text NOT NULL DEFAULT '',revision integer NOT NULL DEFAULT 1,
 active boolean NOT NULL DEFAULT false,deleted_at timestamptz,created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(center,id),FOREIGN KEY(center,year_id) REFERENCES education_years(center,id),
 FOREIGN KEY(center,offering_id,year_id) REFERENCES education_offerings(center,id,year_id),
 FOREIGN KEY(center,space_id) REFERENCES education_spaces(center,id),
 CHECK(start_minute>=0 AND start_minute<end_minute AND end_minute<=1440)
);
CREATE INDEX calendar_drafts_date ON calendar_session_drafts(center,year_id,session_date) WHERE deleted_at IS NULL;
CREATE TABLE calendar_session_draft_instructors(
 center text NOT NULL,draft_id uuid NOT NULL,instructor_id uuid NOT NULL,
 PRIMARY KEY(center,draft_id,instructor_id),FOREIGN KEY(center,draft_id) REFERENCES calendar_session_drafts(center,id),
 FOREIGN KEY(center,instructor_id) REFERENCES education_instructors(center,id)
);
CREATE TABLE calendar_session_draft_commands(center text NOT NULL,actor_id bigint NOT NULL REFERENCES accounts,request_id uuid NOT NULL,fingerprint bytea NOT NULL,record_id uuid NOT NULL,PRIMARY KEY(center,actor_id,request_id),FOREIGN KEY(center,record_id) REFERENCES calendar_session_drafts(center,id));
CREATE TABLE calendar_session_draft_events(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,center text NOT NULL,record_id uuid NOT NULL,actor_id bigint NOT NULL REFERENCES accounts,reason text NOT NULL,before_state jsonb,after_state jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),FOREIGN KEY(center,record_id) REFERENCES calendar_session_drafts(center,id));
CREATE TRIGGER live_references BEFORE INSERT OR UPDATE ON calendar_session_drafts FOR EACH ROW EXECUTE FUNCTION validate_live_references();
CREATE TRIGGER protect_deleted BEFORE UPDATE ON calendar_session_drafts FOR EACH ROW EXECUTE FUNCTION protect_deleted_record();
CREATE TRIGGER live_references BEFORE INSERT OR UPDATE ON calendar_session_draft_instructors FOR EACH ROW EXECUTE FUNCTION validate_live_references();
