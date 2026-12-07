CREATE TABLE question_images (
 center text REFERENCES centers, id uuid NOT NULL DEFAULT gen_random_uuid(),
 owner_id bigint NOT NULL REFERENCES accounts, mime text NOT NULL, data bytea NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(center,id)
);
CREATE TABLE questions (
 center text REFERENCES centers, id uuid NOT NULL DEFAULT gen_random_uuid(),
 author_id bigint NOT NULL REFERENCES accounts, current_version integer NOT NULL DEFAULT 1,
 created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(center,id)
);
CREATE TABLE question_versions (
 center text NOT NULL, question_id uuid NOT NULL, version integer NOT NULL CHECK(version>0),
 content jsonb NOT NULL, answer_key integer NOT NULL,
 actor_id bigint REFERENCES accounts NOT NULL,
 request_id uuid NOT NULL, fingerprint bytea NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(center,question_id,version),
 UNIQUE(center,actor_id,request_id),
 FOREIGN KEY(center,question_id) REFERENCES questions,
 CHECK(answer_key BETWEEN 0 AND 7)
);
CREATE INDEX question_author ON questions(center,author_id,created_at DESC,id);
UPDATE permissions SET implemented=true WHERE code IN ('questions.design','questions.view','questions.keys');
