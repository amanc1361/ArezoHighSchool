-- A row distinguishes a known empty membership from unknown historical data.
-- Group labels are evidence from the snapshot statement inside a new Start.
CREATE TABLE exam_attempt_group_snapshots (
 center text NOT NULL,
 attempt_id uuid NOT NULL,
 captured_at timestamptz NOT NULL DEFAULT statement_timestamp(),
 groups jsonb NOT NULL CHECK(jsonb_typeof(groups)='array'),
 PRIMARY KEY(center,attempt_id),
 FOREIGN KEY(center,attempt_id) REFERENCES exam_attempts
);
CREATE TRIGGER immutable_attempt_groups BEFORE UPDATE OR DELETE ON exam_attempt_group_snapshots FOR EACH ROW EXECUTE FUNCTION exam_attempt_history_immutable();
-- Deliberately no backfill from current membership or incomplete policy history.
