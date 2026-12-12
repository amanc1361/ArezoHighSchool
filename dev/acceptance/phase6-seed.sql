-- Acceptance only: no user database is a permitted target.
DO $$ BEGIN
 IF current_database() !~ '^arezo_phase6_[a-z0-9_]+$' THEN
  RAISE EXCEPTION 'phase6 fixture requires a dedicated arezo_phase6_* database';
 END IF;
END $$;
INSERT INTO accounts(username,display_name,password_hash)
VALUES('phase6.parent','ولی ساختگی پذیرش کلاس',crypt('Arezo-demo-1405',gen_salt('bf',10)));
INSERT INTO memberships(account_id,center,role)
SELECT id,'school','guardian' FROM accounts WHERE username='phase6.parent';
