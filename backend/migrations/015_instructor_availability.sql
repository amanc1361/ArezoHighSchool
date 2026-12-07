CREATE TABLE education_instructors (
 center text NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(), year_id uuid NOT NULL,
 account_id bigint NOT NULL, revision integer NOT NULL DEFAULT 1 CHECK(revision>0),
 daily_minutes integer NOT NULL CHECK(daily_minutes BETWEEN 1 AND 1440),
 weekly_minutes integer NOT NULL CHECK(weekly_minutes BETWEEN 1 AND 10080 AND weekly_minutes>=daily_minutes),
 availability jsonb NOT NULL, exceptions jsonb NOT NULL DEFAULT '[]',
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(center,id), UNIQUE(center,year_id,account_id),
 FOREIGN KEY(center,year_id) REFERENCES education_years(center,id),
 FOREIGN KEY(account_id,center) REFERENCES memberships(account_id,center)
);
CREATE TABLE education_instructor_courses (
 center text NOT NULL, instructor_id uuid NOT NULL, course_id uuid NOT NULL,
 course_kind text NOT NULL DEFAULT 'course' CHECK(course_kind='course'),
 PRIMARY KEY(center,instructor_id,course_id),
 FOREIGN KEY(center,instructor_id) REFERENCES education_instructors(center,id),
 FOREIGN KEY(center,course_id,course_kind) REFERENCES education_catalog(center,id,kind)
);
