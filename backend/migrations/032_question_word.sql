CREATE TABLE question_word_batches (
 center text NOT NULL REFERENCES centers,id uuid NOT NULL DEFAULT gen_random_uuid(),
 owner_id bigint NOT NULL REFERENCES accounts,source_name text NOT NULL,
 payload jsonb NOT NULL,revision integer NOT NULL DEFAULT 1,
 state text NOT NULL DEFAULT 'draft' CHECK(state IN('draft','confirmed','cancelled')),
 confirmed_ids jsonb NOT NULL DEFAULT '[]', created_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL DEFAULT now()+interval '24 hours',
 PRIMARY KEY(center,id)
);
CREATE INDEX question_word_owner ON question_word_batches(center,owner_id,created_at DESC);
