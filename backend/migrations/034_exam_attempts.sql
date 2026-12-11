CREATE TABLE exam_attempts (
 center text NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(), exam_id uuid NOT NULL,
 account_id bigint NOT NULL REFERENCES accounts, number integer NOT NULL CHECK(number>0), start_request uuid NOT NULL,
 started_at timestamptz NOT NULL DEFAULT clock_timestamp(), due_at timestamptz NOT NULL,
 revision integer NOT NULL DEFAULT 1, position integer NOT NULL DEFAULT 0 CHECK(position>=0),
 questions jsonb NOT NULL, answers jsonb NOT NULL DEFAULT '{}',
 submitted_at timestamptz, receipt uuid, reason text, digest text,
 PRIMARY KEY(center,id), FOREIGN KEY(center,exam_id) REFERENCES exams,
 UNIQUE(center,exam_id,account_id,number), UNIQUE(center,exam_id,account_id,start_request),
 CHECK((submitted_at IS NULL AND receipt IS NULL AND reason IS NULL AND digest IS NULL) OR
       (submitted_at IS NOT NULL AND receipt IS NOT NULL AND reason IN('manual','timeout') AND digest IS NOT NULL))
);
CREATE UNIQUE INDEX exam_attempts_one_active ON exam_attempts(center,exam_id,account_id) WHERE submitted_at IS NULL;
CREATE INDEX exam_attempts_expiry ON exam_attempts(due_at) WHERE submitted_at IS NULL;
CREATE TABLE exam_attempt_commands (
 center text NOT NULL, attempt_id uuid NOT NULL, request_id uuid NOT NULL, fingerprint bytea NOT NULL,
 PRIMARY KEY(center,attempt_id,request_id), FOREIGN KEY(center,attempt_id) REFERENCES exam_attempts
);
CREATE TABLE exam_attempt_files (
 center text NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(), attempt_id uuid NOT NULL,
 question_id uuid NOT NULL, request_id uuid NOT NULL, name text NOT NULL, mime text NOT NULL, data bytea NOT NULL,
 PRIMARY KEY(center,id), FOREIGN KEY(center,attempt_id) REFERENCES exam_attempts,
 UNIQUE(center,attempt_id,request_id), CHECK(octet_length(data) BETWEEN 1 AND 8388608)
);
