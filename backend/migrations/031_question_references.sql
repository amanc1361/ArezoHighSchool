CREATE TABLE question_references (
 center text NOT NULL REFERENCES centers, id uuid NOT NULL DEFAULT gen_random_uuid(),
 author_id bigint NOT NULL REFERENCES accounts, current_version integer NOT NULL DEFAULT 1 CHECK(current_version>0),
 revision bigint NOT NULL DEFAULT 1, created_at timestamptz NOT NULL DEFAULT now(),
 deleted_at timestamptz, deleted_by text, deletion_reason text,
 PRIMARY KEY(center,id)
);
CREATE TABLE question_reference_versions (
 center text NOT NULL, reference_id uuid NOT NULL, version integer NOT NULL CHECK(version>0),
 title text NOT NULL, content jsonb NOT NULL, image_id uuid,
 actor_id bigint NOT NULL REFERENCES accounts, request_id uuid NOT NULL, fingerprint bytea NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(center,reference_id,version), UNIQUE(center,actor_id,request_id),
 FOREIGN KEY(center,reference_id) REFERENCES question_references,
 FOREIGN KEY(center,image_id) REFERENCES question_images
);
CREATE INDEX question_reference_author ON question_references(center,author_id,created_at DESC,id);
CREATE FUNCTION immutable_question_reference_version() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 RAISE EXCEPTION 'reference versions are immutable' USING ERRCODE='23514'; END $$;
CREATE TRIGGER immutable_reference_version BEFORE UPDATE OR DELETE ON question_reference_versions
 FOR EACH ROW EXECUTE FUNCTION immutable_question_reference_version();
CREATE TRIGGER protect_reference_deleted BEFORE UPDATE ON question_references
 FOR EACH ROW EXECUTE FUNCTION protect_deleted_record();
CREATE TRIGGER protect_reference_hard_delete BEFORE DELETE ON question_references
 FOR EACH ROW EXECUTE FUNCTION immutable_question_reference_version();
ALTER TABLE question_versions ADD COLUMN reference_id uuid, ADD COLUMN reference_version integer;
ALTER TABLE question_versions ADD CONSTRAINT question_reference_fk FOREIGN KEY(center,reference_id,reference_version)
 REFERENCES question_reference_versions(center,reference_id,version);
ALTER TABLE question_versions ADD CONSTRAINT question_reference_snapshot CHECK ((
 (reference_id IS NULL AND reference_version IS NULL AND NOT(content ? 'reference'))
 OR (reference_id IS NOT NULL AND reference_version IS NOT NULL AND jsonb_typeof(content->'reference')='object'
 AND content->'reference'->>'id'=reference_id::text AND content->'reference'->>'version'=reference_version::text)
) IS TRUE);

CREATE TRIGGER reference_live_sources BEFORE INSERT ON question_reference_versions FOR EACH ROW EXECUTE FUNCTION validate_live_references();
