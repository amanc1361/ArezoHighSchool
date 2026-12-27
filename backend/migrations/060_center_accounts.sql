-- Keep account credentials tied to the center that created them. Historical
-- accounts used in more than one center remain legacy records until their
-- center-owned records can be moved without losing references.
ALTER TABLE accounts ADD COLUMN center text REFERENCES centers;
UPDATE accounts a SET center=m.center FROM memberships m
WHERE m.account_id=a.id AND NOT EXISTS (
 SELECT 1 FROM memberships other WHERE other.account_id=a.id AND other.center<>m.center
);
ALTER TABLE accounts DROP CONSTRAINT accounts_username_key;
ALTER TABLE accounts DROP CONSTRAINT accounts_mobile_key;
CREATE UNIQUE INDEX accounts_center_username ON accounts(center,username) WHERE center IS NOT NULL;
CREATE UNIQUE INDEX accounts_center_mobile ON accounts(center,mobile) WHERE center IS NOT NULL AND mobile IS NOT NULL;
ALTER TABLE memberships ADD COLUMN username text;
UPDATE memberships m SET username=a.username FROM accounts a WHERE a.id=m.account_id;
ALTER TABLE memberships ALTER COLUMN username SET NOT NULL;
CREATE UNIQUE INDEX memberships_center_username ON memberships(center,username);
CREATE FUNCTION membership_center_identity() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE owner_center text; login_name text; phone text;
BEGIN
 SELECT center,username,mobile INTO owner_center,login_name,phone FROM accounts WHERE id=NEW.account_id;
 IF owner_center IS NULL THEN
  IF EXISTS(SELECT FROM memberships WHERE account_id=NEW.account_id AND center<>NEW.center) THEN
   RAISE EXCEPTION 'account belongs to another center' USING ERRCODE='23514';
  END IF;
  UPDATE accounts SET center=NEW.center WHERE id=NEW.account_id AND center IS NULL;
  SELECT center INTO owner_center FROM accounts WHERE id=NEW.account_id FOR UPDATE;
 END IF;
 IF owner_center IS DISTINCT FROM NEW.center THEN
  RAISE EXCEPTION 'account belongs to another center' USING ERRCODE='23514';
 END IF;
 NEW.username=login_name;
 PERFORM pg_advisory_xact_lock(hashtext('arezo.identity.'||NEW.center));
 IF EXISTS (
  SELECT FROM memberships m JOIN accounts a ON a.id=m.account_id
  WHERE m.center=NEW.center AND m.account_id<>NEW.account_id
   AND (m.username=login_name OR m.username=phone OR a.mobile=login_name OR a.mobile=phone)
 ) OR EXISTS (SELECT FROM academy_login_aliases WHERE center=NEW.center AND alias=login_name) THEN
  RAISE EXCEPTION 'center login identifier is already in use' USING ERRCODE='23505';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER membership_center_identity_guard BEFORE INSERT OR UPDATE OF account_id,center ON memberships
 FOR EACH ROW EXECUTE FUNCTION membership_center_identity();
ALTER TABLE mobile_invitations DROP CONSTRAINT mobile_invitations_pkey;
ALTER TABLE mobile_invitations DROP CONSTRAINT mobile_invitations_username_key;
ALTER TABLE mobile_invitations ADD PRIMARY KEY(center,mobile);
CREATE UNIQUE INDEX mobile_invitations_center_username ON mobile_invitations(center,username);
