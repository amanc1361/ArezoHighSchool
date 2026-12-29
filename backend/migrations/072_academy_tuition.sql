-- Mahoor academy redesign: course kinds with separate per-session pricing,
-- enrollment tuition based on the sessions remaining at enrollment time,
-- cash/installment plans, and academy-cancelled session remedy (makeup/credit).
-- Trainee absence never creates a credit; only an academy cancellation does.

ALTER TABLE academy_courses
  ADD COLUMN course_type text NOT NULL DEFAULT 'group'
    CHECK(course_type IN ('group','semi_private','private')),
  ADD COLUMN archived_at timestamptz,
  ADD COLUMN schedule_weekdays integer[] NOT NULL DEFAULT '{}',
  ADD COLUMN schedule_start_minute integer CHECK(schedule_start_minute BETWEEN 0 AND 1439),
  ADD COLUMN schedule_end_minute integer CHECK(schedule_end_minute BETWEEN 1 AND 1440);
ALTER TABLE academy_courses ADD CONSTRAINT academy_course_schedule_window
  CHECK((schedule_start_minute IS NULL)=(schedule_end_minute IS NULL)
        AND (schedule_start_minute IS NULL OR schedule_end_minute>schedule_start_minute));
-- Type/capacity pairing (private=1, semi-private=2..5, group>=2) is enforced
-- by the service on create/edit so pre-existing courses never break migration.

-- Immutable per-enrollment tuition snapshot: the invoice must match this
-- breakdown (remaining sessions x per-session price, minus the discount),
-- not necessarily the full course fee when someone joins mid-course.
CREATE TABLE academy_enrollment_tuition (
  center text NOT NULL DEFAULT 'academy' CHECK(center='academy'),
  enrollment_id uuid NOT NULL,
  course_id uuid NOT NULL,
  enrolled_on date NOT NULL,
  total_sessions integer NOT NULL CHECK(total_sessions BETWEEN 1 AND 10000),
  remaining_sessions integer NOT NULL CHECK(remaining_sessions BETWEEN 1 AND 10000),
  session_fee bigint NOT NULL CHECK(session_fee>=10 AND session_fee%10=0),
  gross bigint NOT NULL CHECK(gross>=10 AND gross%10=0),
  discount_kind text NOT NULL DEFAULT 'none' CHECK(discount_kind IN ('none','percent','amount')),
  -- percent: basis points (10000 = 100%); amount: rials.
  discount_value bigint NOT NULL DEFAULT 0 CHECK(discount_value>=0),
  discount_amount bigint NOT NULL DEFAULT 0 CHECK(discount_amount>=0 AND discount_amount%10=0),
  net bigint NOT NULL CHECK(net>=10 AND net%10=0),
  payment_kind text NOT NULL DEFAULT 'cash' CHECK(payment_kind IN ('cash','installments')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(center,enrollment_id),
  FOREIGN KEY(center,enrollment_id) REFERENCES student_enrollments(center,id),
  FOREIGN KEY(center,course_id) REFERENCES academy_courses(center,id),
  CHECK(remaining_sessions<=total_sessions),
  CHECK(gross=remaining_sessions::bigint*session_fee),
  CHECK(net=gross-discount_amount AND discount_amount<gross),
  CHECK((discount_kind='none')=(discount_amount=0)),
  CHECK(discount_kind<>'percent' OR discount_value BETWEEN 1 AND 9999)
);
CREATE TRIGGER immutable_academy_tuition BEFORE UPDATE OR DELETE ON academy_enrollment_tuition
  FOR EACH ROW EXECUTE FUNCTION attendance_history_immutable();

-- One row per trainee affected by an academy-cancelled session: either a
-- makeup session replaces it, or the per-session value becomes credit.
CREATE TABLE academy_session_credits (
  center text NOT NULL DEFAULT 'academy' CHECK(center='academy'),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  course_id uuid NOT NULL,
  session_id uuid NOT NULL,
  enrollment_id uuid NOT NULL,
  remedy text NOT NULL CHECK(remedy IN ('makeup','credit')),
  amount bigint NOT NULL DEFAULT 0 CHECK(amount>=0 AND amount%10=0),
  makeup_session_id uuid,
  reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 1000),
  actor_id bigint NOT NULL REFERENCES accounts,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(center,id),
  UNIQUE(center,session_id,enrollment_id),
  FOREIGN KEY(center,course_id) REFERENCES academy_courses(center,id),
  FOREIGN KEY(center,session_id) REFERENCES calendar_published_sessions(center,id),
  FOREIGN KEY(center,makeup_session_id) REFERENCES calendar_published_sessions(center,id),
  FOREIGN KEY(center,enrollment_id) REFERENCES student_enrollments(center,id),
  CHECK((remedy='makeup')=(makeup_session_id IS NOT NULL)),
  CHECK(remedy<>'credit' OR amount>0)
);
CREATE INDEX academy_credits_enrollment ON academy_session_credits(center,enrollment_id,remedy);
CREATE TRIGGER immutable_academy_credits BEFORE UPDATE OR DELETE ON academy_session_credits
  FOR EACH ROW EXECUTE FUNCTION attendance_history_immutable();

CREATE TABLE academy_cancel_requests (
  center text NOT NULL DEFAULT 'academy' CHECK(center='academy'),
  actor_id bigint NOT NULL REFERENCES accounts,
  request_id uuid NOT NULL,
  session_id uuid NOT NULL,
  fingerprint bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(center,actor_id,request_id),
  FOREIGN KEY(center,session_id) REFERENCES calendar_published_sessions(center,id)
);

-- The first invoice now matches the enrollment tuition snapshot when one
-- exists (mid-course joiners pay only for remaining sessions); legacy
-- enrollments without a snapshot still match the full course fee.
CREATE OR REPLACE FUNCTION academy_course_fee_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE snap academy_enrollment_tuition%ROWTYPE; expected bigint;
BEGIN
 IF NEW.center='academy' AND NEW.action='issue' THEN
  SELECT * INTO snap FROM academy_enrollment_tuition
   WHERE center=NEW.center AND enrollment_id=NEW.enrollment_id;
  IF FOUND THEN
   IF NEW.amount<>snap.gross OR NEW.discount<>snap.discount_amount THEN
    RAISE EXCEPTION 'academy invoice must match its tuition breakdown' USING ERRCODE='23514';
   END IF;
  ELSE
   SELECT ac.fee INTO expected FROM student_enrollments e JOIN academy_courses ac
    ON ac.center=e.center AND ac.year_id=e.year_id
    WHERE e.center=NEW.center AND e.id=NEW.enrollment_id;
   IF expected IS NULL OR NEW.amount<>expected THEN
    RAISE EXCEPTION 'academy invoice must match its course fee' USING ERRCODE='23514';
   END IF;
  END IF;
 END IF;
 RETURN NEW;
END $$;

-- Course pricing may be edited for future enrollments; issued invoices are
-- protected by their immutable tuition snapshot, so the old price freeze goes.
DROP TRIGGER academy_course_price ON academy_courses;
DROP FUNCTION academy_course_price_guard();

CREATE OR REPLACE FUNCTION guard_future_schedule_sources() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v jsonb; c text; key text; yr text; account_key text; offering_key text; space_key text; hit boolean:=false;
BEGIN
 IF TG_OP='UPDATE' AND NEW IS NOT DISTINCT FROM OLD THEN RETURN NEW; END IF;
 IF TG_OP='DELETE' THEN v:=to_jsonb(OLD); ELSE v:=to_jsonb(NEW); END IF;
 c:=v->>'center';key:=v->>'id';yr:=v->>'year_id';account_key:=v->>'account_id';offering_key:=v->>'offering_id';space_key:=v->>'space_id';
 -- Mahoor: a trainee may join mid-course after sessions are generated (the
 -- service adds them to future rosters), and course title/capacity may be
 -- edited; offering identity stays protected by its own guard trigger.
 IF c='academy' AND TG_OP='INSERT' AND TG_TABLE_NAME IN('student_enrollments','student_class_memberships','student_unit_selections') THEN RETURN NEW; END IF;
 IF c='academy' AND TG_OP='UPDATE' AND TG_TABLE_NAME IN('education_offerings','education_classes') THEN RETURN NEW; END IF;
 IF TG_TABLE_NAME='centers' THEN
  IF TG_OP='UPDATE' AND (to_jsonb(NEW)->>'timezone') IS NOT DISTINCT FROM (to_jsonb(OLD)->>'timezone') THEN RETURN NEW;END IF;
  c:=v->>'slug';hit:=EXISTS(SELECT FROM calendar_published_sessions s WHERE s.center=c AND s.state='scheduled' AND s.ends_at>now());
 ELSIF TG_TABLE_NAME='calendar_blackouts' THEN
  IF NOT coalesce((v->>'active')::boolean,false) OR v->>'deleted_at' IS NOT NULL THEN RETURN NEW;END IF;
  hit:=EXISTS(SELECT FROM calendar_published_sessions s WHERE s.center=c AND s.year_id::text=yr AND s.state='scheduled' AND s.ends_at>now() AND s.session_date BETWEEN (v->>'starts_on')::date AND (v->>'ends_on')::date AND s.start_minute<(v->>'end_minute')::int AND s.end_minute>(v->>'start_minute')::int AND ((v->>'scope')='center' OR ((v->>'scope')='space' AND s.space_id::text=space_key) OR ((v->>'scope')='instructor' AND EXISTS(SELECT FROM calendar_published_instructors i WHERE i.center=s.center AND i.session_id=s.id AND i.instructor_id::text=v->>'instructor_id'))));
 ELSIF TG_TABLE_NAME='memberships' THEN
  IF TG_OP='UPDATE' AND (to_jsonb(NEW)->'active',to_jsonb(NEW)->'role',to_jsonb(NEW)->'deleted_at') IS NOT DISTINCT FROM (to_jsonb(OLD)->'active',to_jsonb(OLD)->'role',to_jsonb(OLD)->'deleted_at') THEN RETURN NEW;END IF;
  hit:=EXISTS(SELECT FROM calendar_reservations r WHERE r.center=c AND r.kind IN('instructor','student') AND r.resource_key=account_key AND r.released_at IS NULL AND r.ends_at>now());
 ELSIF TG_TABLE_NAME='student_unit_selections' THEN
  hit:=EXISTS(SELECT FROM calendar_published_sessions s WHERE s.center=c AND s.offering_id::text=offering_key AND s.state='scheduled' AND s.ends_at>now());
 ELSIF TG_TABLE_NAME IN('student_enrollments','student_class_memberships') THEN
  IF TG_TABLE_NAME='student_class_memberships' THEN SELECT e.account_id::text INTO account_key FROM student_enrollments e WHERE e.center=c AND e.id::text=v->>'enrollment_id';END IF;
  hit:=EXISTS(SELECT FROM calendar_published_sessions s JOIN calendar_published_students u ON u.center=s.center AND u.session_id=s.id WHERE s.center=c AND s.year_id::text=yr AND u.account_id::text=account_key AND s.state='scheduled' AND s.ends_at>now());
 ELSIF TG_TABLE_NAME IN('education_instructors','education_instructor_courses') THEN
  IF TG_TABLE_NAME='education_instructor_courses' THEN key:=v->>'instructor_id';END IF;
  hit:=EXISTS(SELECT FROM calendar_published_sessions s JOIN calendar_published_instructors i ON i.center=s.center AND i.session_id=s.id WHERE s.center=c AND i.instructor_id::text=key AND s.state='scheduled' AND s.ends_at>now());
 ELSIF TG_TABLE_NAME IN('education_offerings','education_offering_instructors','education_offering_equipment') THEN
  IF TG_TABLE_NAME='education_offerings' THEN offering_key:=key;END IF;
  hit:=EXISTS(SELECT FROM calendar_published_sessions s WHERE s.center=c AND s.offering_id::text=offering_key AND s.state='scheduled' AND s.ends_at>now());
 ELSIF TG_TABLE_NAME IN('education_spaces','education_space_equipment') THEN
  IF TG_TABLE_NAME='education_spaces' THEN space_key:=key;END IF;
  hit:=EXISTS(SELECT FROM calendar_published_sessions s WHERE s.center=c AND s.space_id::text=space_key AND s.state='scheduled' AND s.ends_at>now());
 ELSIF TG_TABLE_NAME='education_classes' THEN
  hit:=EXISTS(SELECT FROM calendar_published_sessions s WHERE s.center=c AND s.class_id::text=key AND s.state='scheduled' AND s.ends_at>now());
 ELSIF TG_TABLE_NAME='education_years' THEN
  hit:=EXISTS(SELECT FROM calendar_published_sessions s WHERE s.center=c AND s.year_id::text=key AND s.state='scheduled' AND s.ends_at>now());
 ELSIF TG_TABLE_NAME='education_periods' THEN
  hit:=EXISTS(SELECT FROM calendar_published_sessions s JOIN calendar_publications p ON p.center=s.center AND p.id=s.publication_id WHERE s.center=c AND p.plan_snapshot->'pattern'->>'periodId'=key AND s.state='scheduled' AND s.ends_at>now());
 ELSIF TG_TABLE_NAME IN('education_catalog','education_resource_definitions') THEN
  hit:=EXISTS(SELECT FROM calendar_published_sessions s JOIN education_offerings o ON o.center=s.center AND o.id=s.offering_id JOIN education_classes k ON k.center=s.center AND k.id=s.class_id JOIN education_spaces room ON room.center=s.center AND room.id=s.space_id WHERE s.center=c AND s.state='scheduled' AND s.ends_at>now() AND (o.course_id::text=key OR k.track_id::text=key OR k.grade_id::text=key OR o.space_kind_id::text=key OR room.kind_id::text=key OR EXISTS(SELECT FROM education_offering_equipment e WHERE e.center=o.center AND e.offering_id=o.id AND e.equipment_id::text=key) OR EXISTS(SELECT FROM education_space_equipment e WHERE e.center=room.center AND e.space_id=room.id AND e.equipment_id::text=key)));
 END IF;
 IF hit THEN RAISE EXCEPTION 'future published schedule depends on this record; withdraw future sessions before changing it' USING ERRCODE='23514'; END IF;
 IF TG_OP='DELETE' THEN RETURN OLD;END IF;RETURN NEW;
END $$;
