INSERT INTO permissions(code,title,category,scope,implemented) VALUES
 ('calendar.bells.view','مشاهدهٔ روزها و زنگ‌های مدرسه','تقویم','center',true),
 ('calendar.bells.manage','مدیریت روزها و زنگ‌های مدرسه','تقویم','center',true),
 ('calendar.bells.delete','حذف و بازیابی الگوی زنگ‌ها','تقویم','center',true);
INSERT INTO role_permissions SELECT 'admin',code FROM permissions WHERE code LIKE 'calendar.bells.%';
-- Bell pattern is an aggregate. Stable shift/slot UUIDs live inside the document;
-- audit snapshots retain each version for subsequent timetable compilation.
CREATE TABLE calendar_bell_patterns(
 center text NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),year_id uuid NOT NULL,period_id uuid NOT NULL,
 title text NOT NULL CHECK(btrim(title)<>''),starts_on date NOT NULL,ends_on date NOT NULL,
 shifts jsonb NOT NULL CHECK(jsonb_typeof(shifts)='array' AND jsonb_array_length(shifts) BETWEEN 1 AND 12),
 slots jsonb NOT NULL CHECK(jsonb_typeof(slots)='array' AND jsonb_array_length(slots) BETWEEN 1 AND 500),
 active boolean NOT NULL DEFAULT true,revision integer NOT NULL DEFAULT 1,deleted_at timestamptz,
 PRIMARY KEY(center,id),FOREIGN KEY(center,year_id) REFERENCES education_years(center,id),
 FOREIGN KEY(center,period_id,year_id) REFERENCES education_periods(center,id,year_id),CHECK(starts_on<=ends_on)
);
CREATE INDEX calendar_bell_patterns_year ON calendar_bell_patterns(center,year_id) WHERE deleted_at IS NULL;
CREATE TABLE calendar_bell_commands(center text NOT NULL,actor_id bigint NOT NULL REFERENCES accounts,request_id uuid NOT NULL,fingerprint bytea NOT NULL,record_id uuid NOT NULL,PRIMARY KEY(center,actor_id,request_id),FOREIGN KEY(center,record_id) REFERENCES calendar_bell_patterns(center,id));
CREATE TABLE calendar_bell_events(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,center text NOT NULL,record_id uuid NOT NULL,actor_id bigint NOT NULL REFERENCES accounts,reason text NOT NULL,before_state jsonb,after_state jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),FOREIGN KEY(center,record_id) REFERENCES calendar_bell_patterns(center,id));
CREATE TRIGGER live_references BEFORE INSERT OR UPDATE ON calendar_bell_patterns FOR EACH ROW EXECUTE FUNCTION validate_live_references();
CREATE TRIGGER protect_deleted BEFORE UPDATE ON calendar_bell_patterns FOR EACH ROW EXECUTE FUNCTION protect_deleted_record();
CREATE FUNCTION guard_bell_pattern_dates() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.deleted_at IS NOT NULL THEN RETURN NEW; END IF;
 IF NOT EXISTS(SELECT FROM education_periods p JOIN education_years y ON y.center=p.center AND y.id=p.year_id WHERE p.center=NEW.center AND p.id=NEW.period_id AND p.year_id=NEW.year_id AND p.deleted_at IS NULL AND y.deleted_at IS NULL AND NEW.starts_on>=greatest(p.starts_on,y.starts_on) AND NEW.ends_on<=least(p.ends_on,y.ends_on)) THEN
 RAISE EXCEPTION 'bell pattern outside academic period' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER bell_dates BEFORE INSERT OR UPDATE ON calendar_bell_patterns FOR EACH ROW EXECUTE FUNCTION guard_bell_pattern_dates();
CREATE FUNCTION guard_bell_parent_dates() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF EXISTS(SELECT FROM calendar_bell_patterns b WHERE b.center=NEW.center AND b.deleted_at IS NULL AND ((TG_TABLE_NAME='education_years' AND b.year_id=NEW.id) OR (TG_TABLE_NAME='education_periods' AND b.period_id=NEW.id)) AND (b.starts_on<NEW.starts_on OR b.ends_on>NEW.ends_on)) THEN
 RAISE EXCEPTION 'annual range excludes bell pattern' USING ERRCODE='23514'; END IF; RETURN NEW;
END $$;
CREATE TRIGGER bell_dates BEFORE UPDATE OF starts_on,ends_on ON education_years FOR EACH ROW EXECUTE FUNCTION guard_bell_parent_dates();
CREATE TRIGGER bell_dates BEFORE UPDATE OF starts_on,ends_on ON education_periods FOR EACH ROW EXECUTE FUNCTION guard_bell_parent_dates();
