-- Tasks workflow: priority/category/start date/due time, multiple
-- collaborators, an approver with a review status, checklists, return
-- reasons, deadline reminders and the matching notification kinds.
-- helper_id stays as a denormalised copy of the first collaborator so
-- existing readers keep working.

ALTER TABLE center_tasks
 ADD COLUMN priority text NOT NULL DEFAULT 'normal'
   CHECK (priority IN ('urgent','important','normal')),
 ADD COLUMN category text NOT NULL DEFAULT '' CHECK (length(category) <= 60),
 ADD COLUMN start_date date,
 ADD COLUMN due_time time,
 ADD COLUMN approver_id bigint REFERENCES accounts,
 ADD COLUMN return_reason text NOT NULL DEFAULT '' CHECK (length(return_reason) <= 1000),
 ADD COLUMN reminder_24h_recorded boolean NOT NULL DEFAULT false,
 ADD COLUMN reminder_1h_recorded boolean NOT NULL DEFAULT false,
 ADD CHECK (start_date IS NULL OR start_date <= due);

ALTER TABLE center_tasks DROP CONSTRAINT center_tasks_status_check;
ALTER TABLE center_tasks ADD CHECK (status IN ('todo','doing','review','done'));
CREATE INDEX tasks_reminder ON center_tasks(due)
 WHERE status<>'done' AND (NOT reminder_24h_recorded OR NOT reminder_1h_recorded);

CREATE TABLE task_collaborators (
 center text NOT NULL,
 task_id uuid NOT NULL,
 account_id bigint NOT NULL REFERENCES accounts,
 position integer NOT NULL CHECK (position >= 0),
 PRIMARY KEY (center,task_id,account_id),
 UNIQUE (center,task_id,position),
 FOREIGN KEY (center,task_id) REFERENCES center_tasks(center,id) ON DELETE CASCADE
);
CREATE INDEX task_collaborators_account ON task_collaborators(center,account_id);
INSERT INTO task_collaborators(center,task_id,account_id,position)
SELECT center,id,helper_id,0 FROM center_tasks WHERE helper_id IS NOT NULL;

CREATE TABLE task_checklist_items (
 center text NOT NULL,
 task_id uuid NOT NULL,
 id text NOT NULL CHECK (id ~ '^[A-Za-z0-9_-]{1,64}$'),
 position integer NOT NULL CHECK (position >= 0),
 title text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 160),
 done boolean NOT NULL DEFAULT false,
 PRIMARY KEY (center,task_id,id),
 UNIQUE (center,task_id,position),
 FOREIGN KEY (center,task_id) REFERENCES center_tasks(center,id) ON DELETE CASCADE
);

-- Notification kinds for the workflow. Rules are not seeded: as with every
-- other kind, capture only happens once a manager enables a rule in the
-- notification center (see 044), so no history is replayed on activation.
INSERT INTO notification_catalog VALUES
 ('task.reminder','یادآوری موعد کار','کارها','task'),
 ('task.review','ارسال کار برای تأیید','کارها','task'),
 ('task.approved','تأیید کار','کارها','task'),
 ('task.returned','برگرداندن کار برای اصلاح','کارها','task'),
 ('task.comment','نظر جدید روی کار','کارها','task');

ALTER TABLE notification_targets DROP CONSTRAINT notification_targets_audience_check;
ALTER TABLE notification_targets ADD CHECK (audience IN ('student','teacher','owner','helper','approver'));

-- Capture targets the owner, every collaborator (helper audience) and the
-- approver, optionally excluding the actor (e.g. the comment author).
-- source_key is '<task id>:<discriminator>'; the discriminator is the
-- assignment version, deadline version (plus ':24h'/':1h' for reminders)
-- or the task revision for workflow/comment events. Re-capturing the same
-- source merges targets instead of duplicating the event, which lets the
-- assignment trigger and the store both capture safely in one transaction
-- (collaborator rows are written after the task row). Stale targets left by
-- a merge never deliver: notification_recipient_allowed rechecks current
-- participation before dispatch.
CREATE FUNCTION capture_task_message(t center_tasks,k text,disc text,exclude_actor bigint)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE ev uuid;
BEGIN
 INSERT INTO notification_events(center,kind,source_key,entity_id,rule_revision,config)
 SELECT t.center,k,t.id::text || ':' || disc,t.id,r.revision,r.config
 FROM notification_rules r
 WHERE r.center=t.center AND r.kind=k AND COALESCE((r.config->>'enabled')::boolean,false)
 ON CONFLICT (center,kind,source_key)
 DO UPDATE SET rule_revision=notification_events.rule_revision
 RETURNING id INTO ev;
 IF ev IS NULL THEN RETURN; END IF;
 INSERT INTO notification_targets(event_id,account_id,audience)
 SELECT ev,t.owner_id,'owner'
 WHERE exclude_actor IS NULL OR t.owner_id<>exclude_actor
 ON CONFLICT DO NOTHING;
 INSERT INTO notification_targets(event_id,account_id,audience)
 SELECT ev,c.account_id,'helper' FROM task_collaborators c
 WHERE c.center=t.center AND c.task_id=t.id
   AND (exclude_actor IS NULL OR c.account_id<>exclude_actor)
 ON CONFLICT DO NOTHING;
 IF t.helper_id IS NOT NULL AND (exclude_actor IS NULL OR t.helper_id<>exclude_actor) THEN
   INSERT INTO notification_targets VALUES(ev,t.helper_id,'helper') ON CONFLICT DO NOTHING;
 END IF;
 IF t.approver_id IS NOT NULL AND (exclude_actor IS NULL OR t.approver_id<>exclude_actor) THEN
   INSERT INTO notification_targets VALUES(ev,t.approver_id,'approver') ON CONFLICT DO NOTHING;
 END IF;
END $$;

CREATE OR REPLACE FUNCTION capture_task_message(t center_tasks,k text)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
 PERFORM capture_task_message(t,k,
   CASE WHEN k='task.overdue' THEN t.deadline_version::text ELSE t.assignment::text END,
   NULL);
END $$;

-- Task audiences are checked against current participation; every other
-- audience keeps the previous chain (nonfinancial -> education/tuition).
CREATE OR REPLACE FUNCTION notification_recipient_allowed(ev uuid,who bigint,aud text,subject bigint)
RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT CASE WHEN aud IN ('owner','helper','approver') THEN EXISTS(
   SELECT FROM notification_events e
   JOIN notification_targets n ON n.event_id=e.id
   JOIN center_tasks t ON t.id=e.entity_id AND t.center=e.center
   JOIN effective_permissions p ON p.center=t.center AND p.account_id=who
   WHERE e.id=ev AND e.kind LIKE 'task.%'
     AND n.account_id=who AND n.audience=aud
     AND p.code IN ('tasks.manage','tasks.mine')
     AND CASE aud
       WHEN 'owner' THEN who=t.owner_id
       WHEN 'approver' THEN who=t.approver_id
       ELSE who=t.helper_id OR EXISTS(
         SELECT FROM task_collaborators c
         WHERE c.center=t.center AND c.task_id=t.id AND c.account_id=who)
     END
 ) ELSE nonfinancial_recipient_allowed(ev,who,aud,subject) END
$$;

-- A task event stays current only while the task is still in the state the
-- event describes; assignment/deadline events must also match the current
-- version so a reschedule or reassignment cancels stale deliveries.
CREATE OR REPLACE FUNCTION notification_event_current(ev uuid)
RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT CASE WHEN e.kind LIKE 'task.%' THEN EXISTS(
   SELECT FROM center_tasks t
   WHERE t.center=e.center AND t.id=e.entity_id
     AND starts_with(e.source_key,t.id::text || ':')
     AND CASE e.kind
       WHEN 'task.assigned' THEN t.status<>'done'
         AND e.source_key=t.id::text || ':' || t.assignment
       WHEN 'task.overdue' THEN t.status<>'done'
         AND e.source_key=t.id::text || ':' || t.deadline_version
       WHEN 'task.reminder' THEN t.status<>'done'
         AND e.source_key IN (t.id::text || ':' || t.deadline_version || ':24h',
                               t.id::text || ':' || t.deadline_version || ':1h')
       WHEN 'task.review' THEN t.status='review'
       WHEN 'task.approved' THEN t.status='done'
       WHEN 'task.returned' THEN t.status IN ('doing','todo')
       ELSE true
     END
 ) ELSE education_event_current(ev) END
 FROM notification_events e WHERE e.id=ev
$$;
