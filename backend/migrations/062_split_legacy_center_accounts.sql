-- Move historical multi-center accounts to one account per center without
-- deleting records or changing business record IDs. This migration is atomic.
CREATE TEMP TABLE _center_account_moves (
 old_id bigint NOT NULL, new_id bigint NOT NULL, center text NOT NULL,
 PRIMARY KEY(old_id,center), UNIQUE(new_id)
) ON COMMIT DROP;
DO $$
DECLARE person record; home text; destination text; replacement bigint;
BEGIN
 FOR person IN
  SELECT a.id,a.username,a.display_name,a.password_hash,a.mobile
  FROM accounts a JOIN memberships m ON m.account_id=a.id
  GROUP BY a.id HAVING count(DISTINCT m.center)>1
 LOOP
  SELECT m.center INTO home FROM memberships m JOIN centers c ON c.slug=m.center
  WHERE m.account_id=person.id ORDER BY c.position,m.center LIMIT 1;
  FOR destination IN SELECT m.center FROM memberships m WHERE m.account_id=person.id AND m.center<>home ORDER BY m.center LOOP
   INSERT INTO accounts(center,username,display_name,password_hash,mobile)
   VALUES(destination,person.username,person.display_name,person.password_hash,person.mobile)
   RETURNING id INTO replacement;
   INSERT INTO _center_account_moves VALUES(person.id,replacement,destination);
  END LOOP;
  UPDATE accounts SET center=home WHERE id=person.id;
 END LOOP;
END $$;

-- Preserve the prior constraint and trigger modes for restoration below.
CREATE TEMP TABLE _center_fk_modes ON COMMIT DROP AS
 SELECT n.nspname AS schema_name,t.relname AS table_name,c.conname,c.condeferrable,c.condeferred
 FROM pg_constraint c JOIN pg_class t ON t.oid=c.conrelid
 JOIN pg_namespace n ON n.oid=t.relnamespace
 WHERE c.contype='f' AND n.nspname='public' AND NOT c.condeferrable;
CREATE TEMP TABLE _center_trigger_modes ON COMMIT DROP AS
 SELECT n.nspname AS schema_name,t.relname AS table_name,g.tgname
 FROM pg_trigger g JOIN pg_class t ON t.oid=g.tgrelid
 JOIN pg_namespace n ON n.oid=t.relnamespace
 WHERE n.nspname='public' AND NOT g.tgisinternal AND g.tgenabled='O';
DO $$ DECLARE item record; BEGIN
 IF EXISTS(SELECT FROM _center_account_moves) THEN
  FOR item IN SELECT * FROM _center_fk_modes LOOP
   EXECUTE format('ALTER TABLE %I.%I ALTER CONSTRAINT %I DEFERRABLE INITIALLY DEFERRED',item.schema_name,item.table_name,item.conname);
  END LOOP;
  FOR item IN SELECT * FROM _center_trigger_modes LOOP
   EXECUTE format('ALTER TABLE %I.%I DISABLE TRIGGER %I',item.schema_name,item.table_name,item.tgname);
  END LOOP;
 END IF;
END $$;
SET CONSTRAINTS ALL DEFERRED;
DO $$
DECLARE field record; unknown_table text; remaining boolean;
BEGIN
 IF NOT EXISTS(SELECT FROM _center_account_moves) THEN RETURN; END IF;
 -- A newly added account reference without a center must be handled explicitly.
 SELECT format('%I.%I',n.nspname,t.relname) INTO unknown_table
 FROM pg_attribute a JOIN pg_class t ON t.oid=a.attrelid JOIN pg_namespace n ON n.oid=t.relnamespace
 WHERE n.nspname='public' AND t.relkind IN ('r','p') AND a.attnum>0 AND NOT a.attisdropped
  AND a.atttypid='bigint'::regtype
  AND (a.attname ~ '(^|_)(account|actor|student|guardian|owner|author|helper|requester|reviewer|resolver|creator|decider|subject|recipient|sender)(_|$)'
       OR a.attname IN ('approved_by','updated_by','published_by'))
  AND NOT EXISTS(SELECT FROM pg_attribute center_col WHERE center_col.attrelid=t.oid AND center_col.attname='center' AND NOT center_col.attisdropped)
  AND t.relname NOT IN ('notification_targets','notification_deliveries')
 LIMIT 1;
 IF unknown_table IS NOT NULL THEN RAISE EXCEPTION 'unscoped account reference in %',unknown_table; END IF;
 SELECT format('%I.%I.%I',n.nspname,t.relname,a.attname) INTO unknown_table
 FROM pg_constraint fk JOIN pg_class t ON t.oid=fk.conrelid JOIN pg_namespace n ON n.oid=t.relnamespace
 CROSS JOIN LATERAL unnest(fk.conkey) child(attnum)
 JOIN pg_attribute a ON a.attrelid=t.oid AND a.attnum=child.attnum
 WHERE n.nspname='public' AND fk.contype='f' AND fk.confrelid IN ('accounts'::regclass,'memberships'::regclass)
  AND a.atttypid='bigint'::regtype
  AND NOT (a.attname ~ '(^|_)(account|actor|student|guardian|owner|author|helper|requester|reviewer|resolver|creator|decider|subject|recipient|sender)(_|$)'
       OR a.attname IN ('approved_by','updated_by','published_by'))
 LIMIT 1;
 IF unknown_table IS NOT NULL THEN RAISE EXCEPTION 'unmapped account reference in %',unknown_table; END IF;
 FOR field IN
  SELECT n.nspname AS schema_name,t.relname AS table_name,a.attname AS column_name
  FROM pg_attribute a JOIN pg_class t ON t.oid=a.attrelid JOIN pg_namespace n ON n.oid=t.relnamespace
  WHERE n.nspname='public' AND t.relkind IN ('r','p') AND a.attnum>0 AND NOT a.attisdropped
   AND a.atttypid='bigint'::regtype
   AND (a.attname ~ '(^|_)(account|actor|student|guardian|owner|author|helper|requester|reviewer|resolver|creator|decider|subject|recipient|sender)(_|$)'
        OR a.attname IN ('approved_by','updated_by','published_by'))
   AND EXISTS(SELECT FROM pg_attribute center_col WHERE center_col.attrelid=t.oid AND center_col.attname='center' AND NOT center_col.attisdropped)
  ORDER BY t.relname,a.attname
 LOOP
  EXECUTE format('UPDATE %I.%I AS target SET %I=move.new_id FROM _center_account_moves move WHERE target.center=move.center AND target.%I=move.old_id',
   field.schema_name,field.table_name,field.column_name,field.column_name);
  EXECUTE format('SELECT EXISTS(SELECT FROM %I.%I AS target JOIN _center_account_moves move ON target.center=move.center AND target.%I=move.old_id)',
   field.schema_name,field.table_name,field.column_name) INTO remaining;
  IF remaining THEN RAISE EXCEPTION 'account reference remained in %.%.%',field.schema_name,field.table_name,field.column_name; END IF;
 END LOOP;
 UPDATE notification_targets target SET account_id=move.new_id
 FROM notification_events ev JOIN _center_account_moves move ON move.center=ev.center
 WHERE target.event_id=ev.id AND target.account_id=move.old_id;
 UPDATE notification_deliveries target SET account_id=move.new_id
 FROM notification_events ev JOIN _center_account_moves move ON move.center=ev.center
 WHERE target.event_id=ev.id AND target.account_id=move.old_id;
 UPDATE notification_deliveries target SET subject_id=move.new_id
 FROM notification_events ev JOIN _center_account_moves move ON move.center=ev.center
 WHERE target.event_id=ev.id AND target.subject_id=move.old_id;
 UPDATE marking_reviews target SET primary_actors=array_replace(target.primary_actors,move.old_id,move.new_id)
 FROM _center_account_moves move WHERE target.center=move.center AND move.old_id=ANY(target.primary_actors);
 IF EXISTS(SELECT FROM notification_targets target JOIN notification_events ev ON ev.id=target.event_id
  JOIN _center_account_moves move ON move.center=ev.center AND target.account_id=move.old_id)
  OR EXISTS(SELECT FROM notification_deliveries target JOIN notification_events ev ON ev.id=target.event_id
  JOIN _center_account_moves move ON move.center=ev.center AND (target.account_id=move.old_id OR target.subject_id=move.old_id))
  OR EXISTS(SELECT FROM marking_reviews target JOIN _center_account_moves move ON move.center=target.center AND move.old_id=ANY(target.primary_actors)) THEN
  RAISE EXCEPTION 'a historical account reference remained';
 END IF;
 IF EXISTS(SELECT FROM memberships m JOIN accounts a ON a.id=m.account_id WHERE a.center IS DISTINCT FROM m.center) THEN
  RAISE EXCEPTION 'a membership still points to an account in another center';
 END IF;
END $$;
SET CONSTRAINTS ALL IMMEDIATE;
DO $$ DECLARE item record; BEGIN
 IF EXISTS(SELECT FROM _center_account_moves) THEN
  FOR item IN SELECT * FROM _center_trigger_modes LOOP
   EXECUTE format('ALTER TABLE %I.%I ENABLE TRIGGER %I',item.schema_name,item.table_name,item.tgname);
  END LOOP;
  FOR item IN SELECT * FROM _center_fk_modes LOOP
   EXECUTE format('ALTER TABLE %I.%I ALTER CONSTRAINT %I NOT DEFERRABLE',item.schema_name,item.table_name,item.conname);
  END LOOP;
 END IF;
END $$;
