-- A presentation means the server served the active question, not proof of attention.
-- Historical attempts are deliberately not backfilled.
CREATE TABLE exam_question_presentations (
 center text NOT NULL,
 attempt_id uuid NOT NULL,
 question_id uuid NOT NULL,
 question_version integer NOT NULL CHECK(question_version>0),
 first_presented_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(center,attempt_id,question_id,question_version),
 FOREIGN KEY(center,attempt_id) REFERENCES exam_attempts
);
CREATE INDEX exam_question_presentations_question ON exam_question_presentations(center,question_id,question_version,attempt_id);
CREATE TRIGGER immutable_presentation BEFORE UPDATE OR DELETE ON exam_question_presentations FOR EACH ROW EXECUTE FUNCTION exam_attempt_history_immutable();
UPDATE permissions SET implemented=true WHERE code='questions.analyze';
