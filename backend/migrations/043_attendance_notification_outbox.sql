-- Durable event capture only: no recipients, provider calls or delivery claims.
-- Historical events are deliberately not backfilled.
CREATE TABLE attendance_notification_outbox (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 source_event_id bigint NOT NULL UNIQUE REFERENCES attendance_events(id),
 center text NOT NULL,
 session_id uuid NOT NULL,
 revision integer NOT NULL CHECK(revision>0),
 kind text NOT NULL CHECK(kind IN('attendance.finalized','attendance.reopened')),
 outcome text NOT NULL CHECK(outcome IN('','held','not_held')),
 occurred_at timestamptz NOT NULL,
 UNIQUE(center,session_id,revision),
 FOREIGN KEY(center,session_id) REFERENCES attendance_registers(center,session_id),
 CHECK((kind='attendance.reopened' AND outcome='') OR
       (kind='attendance.finalized' AND outcome IN('held','not_held')))
);
CREATE INDEX attendance_notification_outbox_center ON attendance_notification_outbox(center,occurred_at,id);
CREATE TRIGGER immutable_attendance_notification_event BEFORE UPDATE OR DELETE
 ON attendance_notification_outbox FOR EACH ROW EXECUTE FUNCTION attendance_history_immutable();

CREATE FUNCTION capture_attendance_notification() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE register_outcome text;
BEGIN
 IF NEW.action NOT IN('finalize','reopen') THEN RETURN NEW; END IF;
 SELECT outcome INTO STRICT register_outcome FROM attendance_registers
 WHERE center=NEW.center AND session_id=NEW.session_id;
 INSERT INTO attendance_notification_outbox(source_event_id,center,session_id,revision,kind,outcome,occurred_at)
 VALUES(NEW.id,NEW.center,NEW.session_id,NEW.revision,
   CASE NEW.action WHEN 'finalize' THEN 'attendance.finalized' ELSE 'attendance.reopened' END,
   register_outcome,NEW.created_at);
 RETURN NEW;
END $$;
CREATE TRIGGER capture_attendance_notification AFTER INSERT ON attendance_events
 FOR EACH ROW EXECUTE FUNCTION capture_attendance_notification();
