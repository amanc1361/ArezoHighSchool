-- Answer history and finalization are recorded in the same transaction as the write.
CREATE TABLE exam_attempt_events (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 center text NOT NULL, attempt_id uuid NOT NULL, revision integer NOT NULL,
 action text NOT NULL CHECK(action IN('start','save','manual','timeout')),
 payload jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 FOREIGN KEY(center,attempt_id) REFERENCES exam_attempts
);
CREATE INDEX exam_attempt_events_history ON exam_attempt_events(center,attempt_id,id);
CREATE FUNCTION exam_attempt_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD.submitted_at IS NOT NULL THEN
  RAISE EXCEPTION 'submitted attempt is immutable' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER exam_attempt_frozen BEFORE UPDATE ON exam_attempts FOR EACH ROW EXECUTE FUNCTION exam_attempt_guard();
CREATE FUNCTION exam_attempt_record() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE event_action text;
BEGIN
 event_action := CASE WHEN TG_OP='INSERT' THEN 'start' WHEN NEW.submitted_at IS NOT NULL THEN NEW.reason ELSE 'save' END;
 INSERT INTO exam_attempt_events(center,attempt_id,revision,action,payload)
 VALUES(NEW.center,NEW.id,NEW.revision,event_action,jsonb_build_object('answers',NEW.answers,'position',NEW.position,'receipt',NEW.receipt,'submittedAt',NEW.submitted_at,'digest',NEW.digest));
 RETURN NULL;
END $$;
CREATE TRIGGER exam_attempt_history AFTER INSERT OR UPDATE ON exam_attempts FOR EACH ROW EXECUTE FUNCTION exam_attempt_record();
CREATE FUNCTION exam_attempt_history_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'attempt history is immutable' USING ERRCODE='23514'; END $$;
CREATE TRIGGER immutable_history BEFORE UPDATE OR DELETE ON exam_attempt_events FOR EACH ROW EXECUTE FUNCTION exam_attempt_history_immutable();
CREATE TRIGGER immutable_command BEFORE UPDATE OR DELETE ON exam_attempt_commands FOR EACH ROW EXECUTE FUNCTION exam_attempt_history_immutable();
CREATE TRIGGER immutable_file BEFORE UPDATE OR DELETE ON exam_attempt_files FOR EACH ROW EXECUTE FUNCTION exam_attempt_history_immutable();
