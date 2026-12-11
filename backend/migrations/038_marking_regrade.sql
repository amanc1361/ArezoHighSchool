ALTER TABLE marking_sheets ADD COLUMN key_version integer NOT NULL DEFAULT 0;
ALTER TABLE marking_sheets ADD COLUMN publication_hold boolean NOT NULL DEFAULT false;
CREATE TABLE marking_regrade_batches (
 center text NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),exam_id uuid NOT NULL,
 actor_id bigint NOT NULL REFERENCES accounts,request_id uuid NOT NULL,base_version integer NOT NULL,
 fingerprint bytea NOT NULL,roster_hash text NOT NULL,reason text NOT NULL,changes jsonb NOT NULL,
 preview jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),expires_at timestamptz NOT NULL,
 applied_at timestamptz,target_version integer,
 PRIMARY KEY(center,id),UNIQUE(center,actor_id,request_id),FOREIGN KEY(center,exam_id) REFERENCES exams,
 CHECK((applied_at IS NULL AND target_version IS NULL) OR (applied_at IS NOT NULL AND target_version=base_version+1))
);
CREATE TABLE marking_key_versions (
 center text NOT NULL,exam_id uuid NOT NULL,version integer NOT NULL CHECK(version>0),
 batch_id uuid NOT NULL,overrides jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(center,exam_id,version),UNIQUE(center,batch_id),FOREIGN KEY(center,exam_id) REFERENCES exams,
 FOREIGN KEY(center,batch_id) REFERENCES marking_regrade_batches
);
CREATE TABLE marking_regrade_rows (
 center text NOT NULL,batch_id uuid NOT NULL,sheet_id uuid NOT NULL,
 before_revision integer NOT NULL,before_key_version integer NOT NULL,before_marks jsonb NOT NULL,after_marks jsonb NOT NULL,
 PRIMARY KEY(center,batch_id,sheet_id),FOREIGN KEY(center,batch_id) REFERENCES marking_regrade_batches,
 FOREIGN KEY(center,sheet_id) REFERENCES marking_sheets
);
CREATE TRIGGER immutable_key_version BEFORE UPDATE OR DELETE ON marking_key_versions FOR EACH ROW EXECUTE FUNCTION exam_attempt_history_immutable();
CREATE TRIGGER immutable_regrade_rows BEFORE UPDATE OR DELETE ON marking_regrade_rows FOR EACH ROW EXECUTE FUNCTION exam_attempt_history_immutable();
CREATE FUNCTION marking_batch_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'regrade previews are retained' USING ERRCODE='23514'; END IF;
 IF OLD.applied_at IS NOT NULL OR (to_jsonb(NEW)-'applied_at'-'target_version')<>(to_jsonb(OLD)-'applied_at'-'target_version') THEN
  RAISE EXCEPTION 'frozen regrade batch cannot change' USING ERRCODE='23514';
 END IF; RETURN NEW;
END $$;
CREATE TRIGGER frozen_batch BEFORE UPDATE OR DELETE ON marking_regrade_batches FOR EACH ROW EXECUTE FUNCTION marking_batch_guard();
UPDATE permissions SET implemented=true WHERE code='results.regrade';
