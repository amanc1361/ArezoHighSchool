CREATE TABLE exams (
 center text REFERENCES centers, id uuid NOT NULL DEFAULT gen_random_uuid(),
 author_id bigint NOT NULL REFERENCES accounts, revision integer NOT NULL DEFAULT 1,
 published_at timestamptz,opens_at timestamptz,closes_at timestamptz,timezone text, created_at timestamptz NOT NULL DEFAULT now(),
 content jsonb NOT NULL, PRIMARY KEY(center,id)
);
CREATE TABLE exam_commands (
 center text NOT NULL, actor_id bigint REFERENCES accounts NOT NULL,
 request_id uuid NOT NULL, exam_id uuid NOT NULL, revision integer NOT NULL,
 fingerprint bytea NOT NULL, response jsonb NOT NULL,
 PRIMARY KEY(center,actor_id,request_id),
 FOREIGN KEY(center,exam_id) REFERENCES exams
);
CREATE TABLE exam_questions (
 center text NOT NULL, exam_id uuid NOT NULL, position integer NOT NULL,
 question_id uuid NOT NULL, question_version integer NOT NULL,
 content jsonb NOT NULL, answer_key integer NOT NULL,
 PRIMARY KEY(center,exam_id,position),
 UNIQUE(center,exam_id,question_id),
 FOREIGN KEY(center,exam_id) REFERENCES exams,
 FOREIGN KEY(center,question_id,question_version) REFERENCES question_versions(center,question_id,version)
);
CREATE TABLE exam_audit (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 center text NOT NULL,exam_id uuid NOT NULL,revision integer NOT NULL,
 action text NOT NULL,actor_id bigint REFERENCES accounts NOT NULL,
 content jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(center,exam_id) REFERENCES exams
);
UPDATE permissions SET implemented=true WHERE code IN ('exams.design','exams.publish');
