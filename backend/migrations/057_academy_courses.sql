-- A Mahoor course owns one private educational year. Existing classroom,
-- attendance, family and tuition engines continue to use their normal keys.
UPDATE centers SET title='آموزشگاه ماهور' WHERE slug='academy' AND title='آموزشگاه کنکور هنر';
-- A separate Mahoor account may sign in as "admin" even when the school
-- already owns that globally unique account name. The underlying account
-- retains a distinct username so its password and sessions remain isolated.
CREATE TABLE academy_login_aliases (
 center text NOT NULL DEFAULT 'academy' CHECK(center='academy'),
 alias text NOT NULL,
 account_id bigint NOT NULL REFERENCES accounts(id),
 PRIMARY KEY(center,alias),UNIQUE(center,account_id),
 FOREIGN KEY(account_id,center) REFERENCES memberships(account_id,center)
);
CREATE TABLE academy_courses (
 center text NOT NULL DEFAULT 'academy' CHECK(center='academy'),
 id uuid NOT NULL DEFAULT gen_random_uuid(),
 code text NOT NULL CHECK(length(btrim(code)) BETWEEN 1 AND 40),
 title text NOT NULL CHECK(length(btrim(title)) BETWEEN 1 AND 200),
 year_id uuid NOT NULL,
 offering_id uuid NOT NULL,
 session_plan_id uuid NOT NULL,
 fee bigint NOT NULL CHECK(fee BETWEEN 10 AND 9000000000000000 AND fee%10=0),
 starts_on date NOT NULL,ends_on date NOT NULL,
 capacity integer NOT NULL CHECK(capacity BETWEEN 1 AND 10000),
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(center,id),UNIQUE(center,code),UNIQUE(center,year_id),UNIQUE(center,offering_id),
 FOREIGN KEY(center,year_id) REFERENCES education_years(center,id),
 FOREIGN KEY(center,offering_id,year_id) REFERENCES education_offerings(center,id,year_id),
 FOREIGN KEY(center,session_plan_id,year_id) REFERENCES calendar_weekly_plans(center,id,year_id),
 CHECK(starts_on<ends_on)
);
CREATE INDEX academy_courses_dates ON academy_courses(center,starts_on,ends_on);
CREATE TABLE academy_course_requests (
 center text NOT NULL DEFAULT 'academy' CHECK(center='academy'),
 actor_id bigint NOT NULL REFERENCES accounts,request_id uuid NOT NULL,
 course_id uuid NOT NULL,fingerprint bytea NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(center,actor_id,request_id),
 FOREIGN KEY(center,course_id) REFERENCES academy_courses(center,id)
);
CREATE TABLE academy_enrollment_requests (
 center text NOT NULL DEFAULT 'academy' CHECK(center='academy'),
 actor_id bigint NOT NULL REFERENCES accounts,request_id uuid NOT NULL,
 course_id uuid NOT NULL,enrollment_id uuid NOT NULL,account_id bigint NOT NULL,
 fingerprint bytea NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(center,actor_id,request_id),
 FOREIGN KEY(center,course_id) REFERENCES academy_courses(center,id),
 FOREIGN KEY(center,enrollment_id) REFERENCES student_enrollments(center,id)
);
CREATE TABLE academy_session_requests (
 center text NOT NULL DEFAULT 'academy' CHECK(center='academy'),
 actor_id bigint NOT NULL REFERENCES accounts,request_id uuid NOT NULL,
 course_id uuid NOT NULL,session_id uuid NOT NULL,fingerprint bytea NOT NULL,
 PRIMARY KEY(center,actor_id,request_id),
 FOREIGN KEY(center,course_id) REFERENCES academy_courses(center,id),
 FOREIGN KEY(center,session_id) REFERENCES calendar_published_sessions(center,id)
);

-- The amount of the first invoice is the fee of its course. Payments and
-- reversals remain governed by the existing immutable tuition ledger.
CREATE FUNCTION academy_course_fee_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE expected bigint;
BEGIN
 IF NEW.center='academy' AND NEW.action='issue' THEN
  SELECT ac.fee INTO expected FROM student_enrollments e JOIN academy_courses ac
   ON ac.center=e.center AND ac.year_id=e.year_id
   WHERE e.center=NEW.center AND e.id=NEW.enrollment_id;
  IF expected IS NULL OR NEW.amount<>expected THEN
   RAISE EXCEPTION 'academy invoice must match its course fee' USING ERRCODE='23514';
  END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER academy_course_fee BEFORE INSERT ON tuition_documents
 FOR EACH ROW EXECUTE FUNCTION academy_course_fee_guard();
CREATE FUNCTION academy_course_price_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.fee<>OLD.fee AND EXISTS(
  SELECT FROM student_enrollments e JOIN tuition_documents d
   ON d.center=e.center AND d.enrollment_id=e.id AND d.action='issue'
   WHERE e.center=OLD.center AND e.year_id=OLD.year_id
 ) THEN RAISE EXCEPTION 'course fee has issued invoices' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER academy_course_price BEFORE UPDATE ON academy_courses
 FOR EACH ROW EXECUTE FUNCTION academy_course_price_guard();
