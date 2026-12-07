INSERT INTO permissions(code,title,category,scope,implemented) VALUES
 ('calendar.constraints.view','مشاهدهٔ تعطیلات و مسدودی منابع','تقویم','center',true),
 ('calendar.constraints.manage','مدیریت تعطیلات و مسدودی منابع','تقویم','center',true),
 ('calendar.constraints.delete','حذف و بازیابی تعطیلات و مسدودی','تقویم','center',true);
INSERT INTO role_permissions SELECT 'admin',code FROM permissions WHERE code LIKE 'calendar.constraints.%';
CREATE TABLE calendar_blackouts(
 center text NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),year_id uuid NOT NULL,
 title text NOT NULL CHECK(btrim(title)<>''),scope text NOT NULL CHECK(scope IN('center','space','instructor')),
 space_id uuid,instructor_id uuid,starts_on date NOT NULL,ends_on date NOT NULL,
 start_minute integer NOT NULL DEFAULT 0,end_minute integer NOT NULL DEFAULT 1440,
 reason text NOT NULL CHECK(btrim(reason)<>''),active boolean NOT NULL DEFAULT true,
 revision integer NOT NULL DEFAULT 1,deleted_at timestamptz,
 PRIMARY KEY(center,id),FOREIGN KEY(center,year_id) REFERENCES education_years(center,id),
 FOREIGN KEY(center,space_id) REFERENCES education_spaces(center,id),
 FOREIGN KEY(center,instructor_id,year_id) REFERENCES education_instructors(center,id,year_id),
 CHECK(starts_on<=ends_on),CHECK(start_minute>=0 AND start_minute<end_minute AND end_minute<=1440),
 CHECK((scope='center' AND space_id IS NULL AND instructor_id IS NULL) OR (scope='space' AND space_id IS NOT NULL AND instructor_id IS NULL) OR(scope='instructor' AND instructor_id IS NOT NULL AND space_id IS NULL))
);
CREATE INDEX calendar_blackouts_dates ON calendar_blackouts(center,year_id,starts_on,ends_on) WHERE deleted_at IS NULL AND active;
CREATE TABLE calendar_blackout_commands(center text NOT NULL,actor_id bigint NOT NULL REFERENCES accounts,request_id uuid NOT NULL,fingerprint bytea NOT NULL,record_id uuid NOT NULL,PRIMARY KEY(center,actor_id,request_id),FOREIGN KEY(center,record_id) REFERENCES calendar_blackouts(center,id));
CREATE TABLE calendar_blackout_events(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,center text NOT NULL,record_id uuid NOT NULL,actor_id bigint NOT NULL REFERENCES accounts,reason text NOT NULL,before_state jsonb,after_state jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),FOREIGN KEY(center,record_id) REFERENCES calendar_blackouts(center,id));
CREATE TRIGGER live_references BEFORE INSERT OR UPDATE ON calendar_blackouts FOR EACH ROW EXECUTE FUNCTION validate_live_references();
CREATE TRIGGER protect_deleted BEFORE UPDATE ON calendar_blackouts FOR EACH ROW EXECUTE FUNCTION protect_deleted_record();
-- Restores and direct writes also obey annual boundaries. Keep historical rows
-- intact when an annual range is changed: reject changes excluding live records.
CREATE FUNCTION guard_calendar_blackout_dates() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE y education_years;
BEGIN
 IF NEW.deleted_at IS NOT NULL THEN RETURN NEW; END IF;
 SELECT * INTO y FROM education_years WHERE center=NEW.center AND id=NEW.year_id FOR SHARE;
 IF y.id IS NULL OR y.deleted_at IS NOT NULL OR NEW.starts_on<y.starts_on OR NEW.ends_on>y.ends_on THEN
 RAISE EXCEPTION 'blackout is outside academic year' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER calendar_dates BEFORE INSERT OR UPDATE ON calendar_blackouts FOR EACH ROW EXECUTE FUNCTION guard_calendar_blackout_dates();
CREATE FUNCTION guard_calendar_year_dates() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF EXISTS(SELECT FROM calendar_blackouts b WHERE b.center=NEW.center AND b.year_id=NEW.id AND b.deleted_at IS NULL AND (b.starts_on<NEW.starts_on OR b.ends_on>NEW.ends_on)) THEN
 RAISE EXCEPTION 'academic year excludes calendar constraints' USING ERRCODE='23514'; END IF; RETURN NEW;
END $$;
CREATE TRIGGER calendar_dates BEFORE UPDATE OF starts_on,ends_on ON education_years FOR EACH ROW EXECUTE FUNCTION guard_calendar_year_dates();
