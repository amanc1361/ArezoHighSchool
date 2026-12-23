CREATE TABLE question_publications (
 center text NOT NULL,question_id uuid NOT NULL,version integer NOT NULL,
 published_by bigint NOT NULL REFERENCES accounts,published_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(center,question_id,version),
 FOREIGN KEY(center,question_id,version) REFERENCES question_versions(center,question_id,version)
);
-- Preserve only the deliberately shared current snapshot; never publish private history.
INSERT INTO question_publications(center,question_id,version,published_by)
 SELECT center,id,current_version,author_id FROM questions WHERE is_public AND deleted_at IS NULL;
ALTER TABLE question_sharing_commands ADD COLUMN version integer CHECK(version>=1);
CREATE FUNCTION question_version_public(c text,qid uuid,ver integer) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS(SELECT FROM question_publications p WHERE p.center=c AND p.question_id=qid AND p.version=ver);
$$;
CREATE FUNCTION question_version_visible(c text,qid uuid,ver integer,who bigint) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS(SELECT FROM questions q WHERE q.center=c AND q.id=qid AND q.deleted_at IS NULL AND (q.author_id=who OR question_version_public(c,qid,ver)));
$$;
CREATE OR REPLACE FUNCTION question_bank_visible(c text,qid uuid,who bigint) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS(SELECT FROM questions q WHERE q.center=c AND q.id=qid AND question_version_visible(c,qid,q.current_version,who));
$$;
CREATE OR REPLACE FUNCTION question_reference_visible(c text,rid uuid,ver integer,who bigint) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS(SELECT FROM question_references r WHERE r.center=c AND r.id=rid AND r.deleted_at IS NULL AND
 (r.author_id=who OR EXISTS(SELECT FROM question_versions v WHERE v.center=c AND v.reference_id=rid AND v.reference_version=ver AND question_version_visible(c,v.question_id,v.version,who))));
$$;
