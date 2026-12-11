-- Private analytical evidence captured atomically with a new result release.
-- Old releases are deliberately not reconstructed from mutable evaluations.
CREATE TABLE marking_release_rubrics (
 center text NOT NULL,
 sheet_id uuid NOT NULL,
 release_version integer NOT NULL CHECK(release_version>0),
 question_id uuid NOT NULL,
 question_version integer NOT NULL CHECK(question_version>0),
 definition_hash text NOT NULL CHECK(length(definition_hash)=64),
 criteria jsonb NOT NULL CHECK(jsonb_typeof(criteria)='array' AND jsonb_array_length(criteria) BETWEEN 1 AND 30),
 PRIMARY KEY(center,sheet_id,release_version,question_id),
 FOREIGN KEY(center,sheet_id,release_version) REFERENCES marking_releases(center,sheet_id,version)
);
CREATE TRIGGER immutable_release_rubric BEFORE UPDATE OR DELETE ON marking_release_rubrics FOR EACH ROW EXECUTE FUNCTION exam_attempt_history_immutable();
