INSERT INTO permissions(code,title,category,scope,implemented) VALUES
 ('calendar.changes.view','مشاهدهٔ سابقهٔ اصلاح و جبرانی جلسات','تقویم','center',true),
 ('calendar.changes.manage','لغو تک‌جلسه و ثبت جایگزین یا جبرانی','تقویم','center',true);
INSERT INTO role_permissions SELECT 'admin',code FROM permissions WHERE code IN('calendar.changes.view','calendar.changes.manage') ON CONFLICT DO NOTHING;
CREATE TABLE calendar_session_changes(
 id uuid NOT NULL DEFAULT gen_random_uuid(),center text NOT NULL,source_id uuid NOT NULL,replacement_id uuid,
 action text NOT NULL CHECK(action IN('cancel','reschedule','makeup')),reason text NOT NULL CHECK(length(trim(reason))>0 AND length(reason)<=1000),
 actor_id bigint NOT NULL REFERENCES accounts,created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(center,id),FOREIGN KEY(center,source_id) REFERENCES calendar_published_sessions(center,id),FOREIGN KEY(center,replacement_id) REFERENCES calendar_published_sessions(center,id),
 CHECK((action='cancel' AND replacement_id IS NULL) OR (action<>'cancel' AND replacement_id IS NOT NULL)),CHECK(source_id<>replacement_id)
);
CREATE UNIQUE INDEX one_session_replacement ON calendar_session_changes(center,source_id) WHERE replacement_id IS NOT NULL;
CREATE UNIQUE INDEX one_replacement_parent ON calendar_session_changes(center,replacement_id) WHERE replacement_id IS NOT NULL;
CREATE INDEX session_change_history ON calendar_session_changes(center,source_id,created_at DESC);
CREATE TRIGGER immutable_history BEFORE UPDATE OR DELETE ON calendar_session_changes FOR EACH ROW EXECUTE FUNCTION attendance_history_immutable();
CREATE TABLE calendar_change_commands(center text NOT NULL,actor_id bigint NOT NULL REFERENCES accounts,request_id uuid NOT NULL,fingerprint bytea NOT NULL,change_id uuid NOT NULL,
 PRIMARY KEY(center,actor_id,request_id),FOREIGN KEY(center,change_id) REFERENCES calendar_session_changes(center,id));
-- Published course/class identity cannot be repurposed after cancellation.
CREATE FUNCTION guard_published_offering_identity() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF (NEW.course_id,NEW.class_id,NEW.year_id,NEW.period_id) IS DISTINCT FROM (OLD.course_id,OLD.class_id,OLD.year_id,OLD.period_id)
 AND EXISTS(SELECT FROM calendar_published_sessions WHERE center=OLD.center AND offering_id=OLD.id)
 THEN RAISE EXCEPTION 'published offering identity is fixed; create a new offering' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER fixed_published_identity BEFORE UPDATE ON education_offerings FOR EACH ROW EXECUTE FUNCTION guard_published_offering_identity();
