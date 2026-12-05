CREATE TABLE permissions (code text PRIMARY KEY, title text NOT NULL);
INSERT INTO permissions VALUES
 ('questions.design','طراحی سؤال'), ('exams.publish','انتشار آزمون'),
 ('answers.grade','تصحیح'), ('finance.view','مشاهدهٔ امور مالی'), ('messages.bulk','ارسال پیام انبوه');

ALTER TABLE memberships ADD COLUMN grants text[] NOT NULL DEFAULT '{}',
 ADD COLUMN revision bigint NOT NULL DEFAULT 1;
ALTER TABLE membership_history ADD COLUMN old_grants text[],
 ADD COLUMN new_grants text[];

CREATE FUNCTION validate_member_access() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF EXISTS (SELECT FROM unnest(NEW.grants) g WHERE NOT EXISTS (SELECT FROM permissions WHERE code=g))
 THEN RAISE EXCEPTION 'unknown permission' USING ERRCODE='23514'; END IF;
 NEW.grants := ARRAY(SELECT DISTINCT g FROM unnest(NEW.grants) g ORDER BY g);
 IF TG_OP='UPDATE' AND (NEW.role,NEW.active,NEW.grants) IS DISTINCT FROM (OLD.role,OLD.active,OLD.grants)
 THEN NEW.revision := OLD.revision+1; END IF;
 RETURN NEW;
END;
$$;
CREATE TRIGGER validate_member_access BEFORE INSERT OR UPDATE ON memberships
 FOR EACH ROW EXECUTE FUNCTION validate_member_access();

CREATE OR REPLACE FUNCTION record_membership_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='UPDATE' AND NEW.revision=OLD.revision THEN RETURN NULL; END IF;
 INSERT INTO membership_history(account_id,center,old_role,new_role,old_active,new_active,old_grants,new_grants,changed_by)
 VALUES(COALESCE(NEW.account_id,OLD.account_id),COALESCE(NEW.center,OLD.center),
 OLD.role,NEW.role,OLD.active,NEW.active,OLD.grants,NEW.grants,
 COALESCE(NULLIF(current_setting('arezo.actor',true),''),session_user));
 IF TG_OP='UPDATE' AND NOT NEW.active THEN
 DELETE FROM sessions WHERE account_id=NEW.account_id AND center=NEW.center;
 END IF;
 RETURN NULL;
END;
$$;
