CREATE TABLE membership_history (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  account_id bigint NOT NULL, center text NOT NULL,
  old_role text, new_role text, old_active boolean, new_active boolean,
  changed_at timestamptz NOT NULL DEFAULT now(),
  changed_by text NOT NULL
);
CREATE FUNCTION record_membership_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='UPDATE' AND NEW.role=OLD.role AND NEW.active=OLD.active THEN
    RETURN NEW;
  END IF;
  INSERT INTO membership_history(account_id,center,old_role,new_role,old_active,new_active,changed_by)
  VALUES (COALESCE(NEW.account_id,OLD.account_id),COALESCE(NEW.center,OLD.center),
          OLD.role,NEW.role,OLD.active,NEW.active,
          COALESCE(NULLIF(current_setting('arezo.actor',true),''),session_user));
  IF TG_OP='UPDATE' AND NOT NEW.active THEN
    DELETE FROM sessions WHERE account_id=NEW.account_id AND center=NEW.center;
  END IF;
  RETURN NULL;
END;
$$;
CREATE TRIGGER membership_change AFTER INSERT OR UPDATE OR DELETE ON memberships
FOR EACH ROW EXECUTE FUNCTION record_membership_change();
