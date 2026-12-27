CREATE TABLE academy_bulk_enrollment_requests (
 center text NOT NULL DEFAULT 'academy' CHECK(center='academy'),
 actor_id bigint NOT NULL REFERENCES accounts,
 request_id uuid NOT NULL,
 course_id uuid NOT NULL,
 fingerprint bytea NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(center,actor_id,request_id),
 FOREIGN KEY(center,course_id) REFERENCES academy_courses(center,id)
);
