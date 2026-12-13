UPDATE permissions SET implemented=true, scope='center' WHERE code='tasks.manage';
INSERT INTO permissions(code,title,category,scope,implemented)
VALUES ('tasks.mine','پیگیری کارهای واگذارشده','وظایف و پیام','assigned',true);
INSERT INTO role_permissions(role,permission) VALUES
 ('admin','tasks.manage'),('teacher','tasks.mine'),('deputy','tasks.mine') ON CONFLICT DO NOTHING;

CREATE TABLE center_tasks (
 center text NOT NULL REFERENCES centers,
 id uuid NOT NULL DEFAULT gen_random_uuid(),
 title text NOT NULL CHECK (length(title) BETWEEN 1 AND 160),
 description text NOT NULL,
 owner_id bigint NOT NULL REFERENCES accounts,
 helper_id bigint REFERENCES accounts,
 due date NOT NULL,
 parent_id uuid,
 prerequisite_id uuid,
 status text NOT NULL DEFAULT 'todo' CHECK (status IN ('todo','doing','done')),
 revision integer NOT NULL DEFAULT 1,
 assignment integer NOT NULL DEFAULT 1,
 deadline_version integer NOT NULL DEFAULT 1,
 overdue_recorded boolean NOT NULL DEFAULT false,
 PRIMARY KEY(center,id),
 FOREIGN KEY(center,parent_id) REFERENCES center_tasks(center,id),
 FOREIGN KEY(center,prerequisite_id) REFERENCES center_tasks(center,id),
 CHECK (owner_id <> helper_id)
);
CREATE INDEX tasks_due ON center_tasks(due) WHERE NOT overdue_recorded AND status <> 'done';
CREATE INDEX tasks_parent ON center_tasks(center,parent_id);
CREATE INDEX tasks_dependency ON center_tasks(center,prerequisite_id);
CREATE TABLE task_changes (
 center text NOT NULL,
 task_id uuid NOT NULL,
 actor bigint NOT NULL REFERENCES accounts,
 request_id uuid NOT NULL,
 fingerprint bytea NOT NULL,
 revision integer NOT NULL,
 action text NOT NULL,
 comment text NOT NULL DEFAULT '',
 filename text NOT NULL DEFAULT '',
 attachment bytea,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(center,actor,request_id),
 UNIQUE(center,task_id,revision),
 FOREIGN KEY(center,task_id) REFERENCES center_tasks(center,id)
);

ALTER TABLE notification_catalog DROP CONSTRAINT notification_catalog_scope_check;
ALTER TABLE notification_catalog ADD CHECK(scope IN ('attendance','learning','classes','enrollment','exam','task'));
ALTER TABLE notification_targets DROP CONSTRAINT notification_targets_audience_check;
ALTER TABLE notification_targets ADD CHECK(audience IN ('student','teacher','owner','helper'));
INSERT INTO notification_catalog VALUES
 ('task.assigned','واگذاری کار','کارها','task'),
 ('task.overdue','گذشتن از موعد کار','کارها','task');

CREATE FUNCTION capture_task_message(t center_tasks,k text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE ev uuid;
BEGIN
 INSERT INTO notification_events(center,kind,source_key,entity_id,rule_revision,config)
 SELECT t.center,k,t.id::text || ':' || CASE WHEN k='task.overdue' THEN t.deadline_version ELSE t.assignment END,t.id,r.revision,r.config
 FROM notification_rules r WHERE r.center=t.center AND r.kind=k AND (r.config->>'enabled')::boolean
 ON CONFLICT DO NOTHING RETURNING id INTO ev;
 IF ev IS NULL THEN RETURN; END IF;
 INSERT INTO notification_targets VALUES(ev,t.owner_id,'owner');
 IF t.helper_id IS NOT NULL THEN INSERT INTO notification_targets VALUES(ev,t.helper_id,'helper'); END IF;
END $$;

ALTER FUNCTION notification_recipient_allowed(uuid,bigint,text,bigint) RENAME TO education_recipient_allowed;
CREATE FUNCTION notification_recipient_allowed(ev uuid,who bigint,aud text,subject bigint) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT CASE WHEN aud IN ('owner','helper') THEN EXISTS(
   SELECT FROM notification_events e JOIN notification_targets n ON n.event_id=e.id
   JOIN center_tasks t ON t.id=e.entity_id AND t.center=e.center
   JOIN effective_permissions p ON p.center=t.center AND p.account_id=who
   WHERE e.id=ev AND n.account_id=who AND n.audience=aud AND p.code IN ('tasks.manage','tasks.mine')
     AND who=CASE aud WHEN 'owner' THEN t.owner_id ELSE t.helper_id END
 ) ELSE education_recipient_allowed(ev,who,aud,subject) END
$$;

ALTER FUNCTION notification_event_current(uuid) RENAME TO education_event_current;
CREATE FUNCTION notification_event_current(ev uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT CASE WHEN e.kind IN ('task.assigned','task.overdue') THEN EXISTS(
    SELECT FROM center_tasks t WHERE t.center=e.center AND t.id=e.entity_id AND t.status<>'done'
      AND e.source_key=t.id::text || ':' || CASE WHEN e.kind='task.overdue' THEN t.deadline_version ELSE t.assignment END
 ) ELSE education_event_current(ev) END FROM notification_events e WHERE e.id=ev
$$;

CREATE FUNCTION capture_task_assignment() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.status<>'done' AND (TG_OP='INSERT' OR OLD.assignment<>NEW.assignment) THEN
   PERFORM capture_task_message(NEW,'task.assigned');
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER task_assignment AFTER INSERT OR UPDATE OF assignment ON center_tasks
 FOR EACH ROW EXECUTE FUNCTION capture_task_assignment();
