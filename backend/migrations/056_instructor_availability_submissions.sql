CREATE TABLE education_instructor_availability_submissions (
 center text NOT NULL,
 id uuid NOT NULL DEFAULT gen_random_uuid(),
 year_id uuid NOT NULL,
 account_id bigint NOT NULL,
 revision integer NOT NULL DEFAULT 1 CHECK(revision>0),
 ranges jsonb NOT NULL CHECK(valid_instructor_preferences(ranges)),
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(center,id),
 UNIQUE(center,year_id,account_id),
 FOREIGN KEY(center,year_id) REFERENCES education_years(center,id),
 FOREIGN KEY(account_id,center) REFERENCES memberships(account_id,center)
);
