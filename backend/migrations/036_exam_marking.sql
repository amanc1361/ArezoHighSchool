CREATE TABLE marking_sheets (
 center text NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),attempt_id uuid NOT NULL,
 revision integer NOT NULL DEFAULT 1,initialized boolean NOT NULL DEFAULT false,marks jsonb NOT NULL DEFAULT '[]',
 PRIMARY KEY(center,id),UNIQUE(center,attempt_id),FOREIGN KEY(center,attempt_id) REFERENCES exam_attempts
);
INSERT INTO marking_sheets(center,attempt_id) SELECT center,id FROM exam_attempts WHERE submitted_at IS NOT NULL;
CREATE FUNCTION marking_enqueue() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.submitted_at IS NOT NULL THEN
  INSERT INTO marking_sheets(center,attempt_id) VALUES(NEW.center,NEW.id) ON CONFLICT(center,attempt_id) DO NOTHING;
 END IF; RETURN NULL;
END $$;
CREATE TRIGGER marking_ready AFTER INSERT OR UPDATE ON exam_attempts FOR EACH ROW EXECUTE FUNCTION marking_enqueue();
CREATE TABLE marking_releases (
 center text NOT NULL,sheet_id uuid NOT NULL,version integer NOT NULL,revision integer NOT NULL,
 payload jsonb NOT NULL,published_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(center,sheet_id,version),UNIQUE(center,sheet_id,revision),FOREIGN KEY(center,sheet_id) REFERENCES marking_sheets
);
CREATE TABLE marking_commands (
 center text NOT NULL,sheet_id uuid NOT NULL,actor_id bigint NOT NULL REFERENCES accounts,request_id uuid NOT NULL,
 fingerprint bytea NOT NULL,version integer NOT NULL DEFAULT 0,
 PRIMARY KEY(center,sheet_id,actor_id,request_id),FOREIGN KEY(center,sheet_id) REFERENCES marking_sheets
);
CREATE TABLE marking_events (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,center text NOT NULL,sheet_id uuid NOT NULL,
 actor_id bigint REFERENCES accounts,revision integer NOT NULL,action text NOT NULL,reason text NOT NULL,payload jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),FOREIGN KEY(center,sheet_id) REFERENCES marking_sheets
);
CREATE INDEX marking_history ON marking_events(center,sheet_id,id);
CREATE TRIGGER immutable_history BEFORE UPDATE OR DELETE ON marking_events FOR EACH ROW EXECUTE FUNCTION exam_attempt_history_immutable();
CREATE TRIGGER immutable_release BEFORE UPDATE OR DELETE ON marking_releases FOR EACH ROW EXECUTE FUNCTION exam_attempt_history_immutable();
CREATE TRIGGER immutable_command BEFORE UPDATE OR DELETE ON marking_commands FOR EACH ROW EXECUTE FUNCTION exam_attempt_history_immutable();
UPDATE permissions SET implemented=true WHERE code IN('answers.grade','results.publish');
