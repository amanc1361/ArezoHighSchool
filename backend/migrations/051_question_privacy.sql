ALTER TABLE questions ADD COLUMN is_public boolean NOT NULL DEFAULT false, ADD COLUMN sharing_revision integer NOT NULL DEFAULT 0;
CREATE INDEX question_bank_owner ON questions(center,author_id,created_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX question_bank_shared ON questions(center,created_at DESC) WHERE is_public AND deleted_at IS NULL;
CREATE TABLE question_sharing_commands (
 center text NOT NULL REFERENCES centers,actor_id bigint NOT NULL REFERENCES accounts,request_id uuid NOT NULL,
 question_id uuid NOT NULL,revision integer NOT NULL,is_public boolean NOT NULL,fingerprint bytea NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(center,actor_id,request_id),FOREIGN KEY(center,question_id) REFERENCES questions(center,id)
);
CREATE TRIGGER immutable_history BEFORE UPDATE OR DELETE ON question_sharing_commands FOR EACH ROW EXECUTE FUNCTION attendance_history_immutable();
CREATE FUNCTION question_bank_visible(c text,qid uuid,who bigint) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS(SELECT FROM questions q WHERE q.center=c AND q.id=qid AND q.deleted_at IS NULL AND (q.author_id=who OR q.is_public));
$$;
CREATE FUNCTION question_reference_visible(c text,rid uuid,ver integer,who bigint) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS(SELECT FROM question_references r WHERE r.center=c AND r.id=rid AND r.deleted_at IS NULL AND
 (r.author_id=who OR EXISTS(SELECT FROM question_versions v JOIN questions q ON q.center=v.center AND q.id=v.question_id WHERE v.center=c AND v.reference_id=rid AND v.reference_version=ver AND q.is_public AND q.deleted_at IS NULL)));
$$;
