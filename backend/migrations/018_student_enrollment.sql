CREATE EXTENSION IF NOT EXISTS btree_gist;
UPDATE permissions SET implemented=true,title='مدیریت ثبت‌نام و انتخاب واحد' WHERE code='enrollment.manage';
INSERT INTO permissions(code,title,category,scope,implemented) VALUES
 ('enrollment.view','مشاهدهٔ ثبت‌نام و انتخاب واحد','آموزش','center',true),
 ('enrollment.delete','حذف و بازیابی ثبت‌نام و عضویت آموزشی','آموزش','center',true);
INSERT INTO role_permissions SELECT 'admin',code FROM permissions WHERE code IN('enrollment.view','enrollment.delete') ON CONFLICT DO NOTHING;
CREATE TABLE student_enrollments (
 center text NOT NULL REFERENCES centers,id uuid NOT NULL DEFAULT gen_random_uuid(),year_id uuid NOT NULL,
 account_id bigint NOT NULL,track_id uuid NOT NULL,grade_id uuid NOT NULL,
 track_kind text NOT NULL DEFAULT 'track' CHECK(track_kind='track'),grade_kind text NOT NULL DEFAULT 'grade' CHECK(grade_kind='grade'),
 starts_on date NOT NULL,ends_on date NOT NULL,note text NOT NULL DEFAULT '',revision integer NOT NULL DEFAULT 1,
 deleted_at timestamptz,created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(center,id),UNIQUE(center,id,year_id),UNIQUE(center,year_id,account_id),CHECK(starts_on<=ends_on),
 FOREIGN KEY(center,year_id) REFERENCES education_years(center,id),
 FOREIGN KEY(account_id,center) REFERENCES memberships(account_id,center),
 FOREIGN KEY(center,track_id,track_kind) REFERENCES education_catalog(center,id,kind),
 FOREIGN KEY(center,grade_id,grade_kind) REFERENCES education_catalog(center,id,kind)
);
CREATE TABLE student_class_memberships (
 center text NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),year_id uuid NOT NULL,enrollment_id uuid NOT NULL,class_id uuid NOT NULL,
 starts_on date NOT NULL,ends_on date NOT NULL,revision integer NOT NULL DEFAULT 1,deleted_at timestamptz,
 PRIMARY KEY(center,id),UNIQUE(center,id,year_id),CHECK(starts_on<=ends_on),
 FOREIGN KEY(center,enrollment_id,year_id) REFERENCES student_enrollments(center,id,year_id),
 FOREIGN KEY(center,class_id,year_id) REFERENCES education_classes(center,id,year_id),
 EXCLUDE USING gist(center WITH =,enrollment_id WITH =,daterange(starts_on,ends_on,'[]') WITH &&) WHERE(deleted_at IS NULL)
);
CREATE TABLE student_unit_selections (
 center text NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),year_id uuid NOT NULL,enrollment_id uuid NOT NULL,
 membership_id uuid NOT NULL,offering_id uuid NOT NULL,starts_on date NOT NULL,ends_on date NOT NULL,
 revision integer NOT NULL DEFAULT 1,deleted_at timestamptz,
 PRIMARY KEY(center,id),CHECK(starts_on<=ends_on),
 FOREIGN KEY(center,enrollment_id,year_id) REFERENCES student_enrollments(center,id,year_id),
 FOREIGN KEY(center,membership_id,year_id) REFERENCES student_class_memberships(center,id,year_id),
 FOREIGN KEY(center,offering_id,year_id) REFERENCES education_offerings(center,id,year_id),
 EXCLUDE USING gist(center WITH =,enrollment_id WITH =,offering_id WITH =,daterange(starts_on,ends_on,'[]') WITH &&) WHERE(deleted_at IS NULL)
);
CREATE TABLE enrollment_commands (
 center text NOT NULL,actor_id bigint NOT NULL,request_id uuid NOT NULL,fingerprint bytea NOT NULL,response jsonb NOT NULL,
 PRIMARY KEY(center,actor_id,request_id)
);
CREATE TABLE enrollment_events (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,center text NOT NULL,enrollment_id uuid NOT NULL,
 actor_id bigint NOT NULL REFERENCES accounts,action text NOT NULL,payload jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(center,enrollment_id) REFERENCES student_enrollments(center,id)
);
CREATE INDEX enrollment_events_profile ON enrollment_events(center,enrollment_id,id DESC);
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['student_enrollments','student_class_memberships','student_unit_selections'] LOOP
  EXECUTE format('CREATE TRIGGER live_references BEFORE INSERT OR UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION validate_live_references()',t);
  EXECUTE format('CREATE TRIGGER protect_deleted BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION protect_deleted_record()',t);
 END LOOP;
END $$;
-- Capacity cannot be lowered underneath any already allocated dated seat.
CREATE FUNCTION guard_enrollment_capacity() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE peak bigint;
BEGIN
 IF TG_TABLE_NAME='education_classes' THEN
  WITH events AS(SELECT starts_on d,1 delta FROM student_class_memberships WHERE center=NEW.center AND class_id=NEW.id AND deleted_at IS NULL UNION ALL SELECT ends_on+1,-1 FROM student_class_memberships WHERE center=NEW.center AND class_id=NEW.id AND deleted_at IS NULL),daily AS(SELECT d,sum(delta)delta FROM events GROUP BY d),running AS(SELECT sum(delta)OVER(ORDER BY d)n FROM daily) SELECT coalesce(max(n),0) INTO peak FROM running;
 ELSE
  WITH events AS(SELECT starts_on d,1 delta FROM student_unit_selections WHERE center=NEW.center AND offering_id=NEW.id AND deleted_at IS NULL UNION ALL SELECT ends_on+1,-1 FROM student_unit_selections WHERE center=NEW.center AND offering_id=NEW.id AND deleted_at IS NULL),daily AS(SELECT d,sum(delta)delta FROM events GROUP BY d),running AS(SELECT sum(delta)OVER(ORDER BY d)n FROM daily) SELECT coalesce(max(n),0) INTO peak FROM running;
 END IF;
 IF NEW.capacity<peak THEN RAISE EXCEPTION 'capacity below allocated seats' USING ERRCODE='23514'; END IF;RETURN NEW;
END $$;
CREATE TRIGGER allocated_class_capacity BEFORE UPDATE OF capacity ON education_classes FOR EACH ROW EXECUTE FUNCTION guard_enrollment_capacity();
CREATE TRIGGER allocated_offering_capacity BEFORE UPDATE OF capacity ON education_offerings FOR EACH ROW EXECUTE FUNCTION guard_enrollment_capacity();
CREATE FUNCTION guard_enrollment_dates() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF TG_TABLE_NAME='education_years' THEN
  IF EXISTS(SELECT FROM student_enrollments WHERE center=NEW.center AND year_id=NEW.id AND deleted_at IS NULL AND (starts_on<NEW.starts_on OR ends_on>NEW.ends_on)) THEN RAISE EXCEPTION 'year contains student enrollments' USING ERRCODE='23514';END IF;
 ELSE
  IF EXISTS(SELECT FROM student_unit_selections u JOIN education_offerings o ON o.center=u.center AND o.id=u.offering_id WHERE o.center=NEW.center AND o.period_id=NEW.id AND u.deleted_at IS NULL AND (u.starts_on<NEW.starts_on OR u.ends_on>NEW.ends_on)) THEN RAISE EXCEPTION 'period contains unit selections' USING ERRCODE='23514';END IF;
 END IF;RETURN NEW;
END $$;
CREATE TRIGGER enrolled_year_dates BEFORE UPDATE OF starts_on,ends_on ON education_years FOR EACH ROW EXECUTE FUNCTION guard_enrollment_dates();
CREATE TRIGGER enrolled_period_dates BEFORE UPDATE OF starts_on,ends_on ON education_periods FOR EACH ROW EXECUTE FUNCTION guard_enrollment_dates();
