CREATE EXTENSION IF NOT EXISTS btree_gist;
INSERT INTO permissions(code,title,category,scope,implemented) VALUES
 ('calendar.publications.view','مشاهدهٔ برنامه‌های منتشرشدهٔ مرکز','تقویم','center',true),
 ('calendar.publications.publish','رزرو و انتشار برنامهٔ هفتگی','تقویم','center',true),
 ('calendar.publications.withdraw','لغو جلسات آیندهٔ نسخهٔ منتشرشده','تقویم','center',true),
 ('calendar.publications.mine','مشاهدهٔ برنامهٔ منتشرشدهٔ خود','تقویم','center',true);
INSERT INTO role_permissions SELECT 'admin',code FROM permissions WHERE code LIKE 'calendar.publications.%';
INSERT INTO role_permissions(role,permission) VALUES('teacher','calendar.publications.mine'),('student','calendar.publications.mine');
CREATE TABLE calendar_publications(
 center text NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),plan_id uuid NOT NULL,year_id uuid NOT NULL,
 title text NOT NULL,plan_revision integer NOT NULL,plan_snapshot jsonb NOT NULL,
 starts_on date NOT NULL,ends_on date NOT NULL,timezone text NOT NULL,
 status text NOT NULL DEFAULT 'published' CHECK(status IN('published','withdrawn')),revision integer NOT NULL DEFAULT 1,
 actor_id bigint NOT NULL REFERENCES accounts,reason text NOT NULL,published_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(center,id),UNIQUE(center,id,year_id),FOREIGN KEY(center,plan_id) REFERENCES calendar_weekly_plans(center,id),FOREIGN KEY(center,year_id) REFERENCES education_years(center,id),CHECK(starts_on<=ends_on)
);
CREATE TABLE calendar_published_sessions(
 center text NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),publication_id uuid NOT NULL,year_id uuid NOT NULL,
 entry_id uuid NOT NULL,offering_id uuid NOT NULL,class_id uuid NOT NULL,space_id uuid NOT NULL,
 session_date date NOT NULL,start_minute integer NOT NULL,end_minute integer NOT NULL,teaching_minutes integer NOT NULL,
 starts_at timestamptz NOT NULL,ends_at timestamptz NOT NULL,lesson_kind text NOT NULL CHECK(lesson_kind IN('theory','practical')),
 state text NOT NULL DEFAULT 'scheduled' CHECK(state IN('scheduled','cancelled')),snapshot jsonb NOT NULL,
 PRIMARY KEY(center,id),UNIQUE(center,id,year_id),UNIQUE(center,publication_id,entry_id,session_date),
 FOREIGN KEY(center,publication_id,year_id) REFERENCES calendar_publications(center,id,year_id),
 FOREIGN KEY(center,offering_id,year_id) REFERENCES education_offerings(center,id,year_id),FOREIGN KEY(center,class_id,year_id) REFERENCES education_classes(center,id,year_id),FOREIGN KEY(center,space_id) REFERENCES education_spaces(center,id),
 CHECK(starts_at<ends_at),CHECK(start_minute>=0 AND start_minute<end_minute AND end_minute<=1440),CHECK(teaching_minutes>0 AND teaching_minutes<=end_minute-start_minute)
);
CREATE INDEX published_session_dates ON calendar_published_sessions(center,session_date,state);
CREATE TABLE calendar_published_instructors(center text NOT NULL,session_id uuid NOT NULL,year_id uuid NOT NULL,instructor_id uuid NOT NULL,account_id bigint NOT NULL REFERENCES accounts,
 PRIMARY KEY(center,session_id,instructor_id),FOREIGN KEY(center,session_id,year_id) REFERENCES calendar_published_sessions(center,id,year_id),FOREIGN KEY(center,instructor_id,year_id) REFERENCES education_instructors(center,id,year_id));
CREATE TABLE calendar_published_students(center text NOT NULL,session_id uuid NOT NULL,account_id bigint NOT NULL REFERENCES accounts,
 PRIMARY KEY(center,session_id,account_id),FOREIGN KEY(center,session_id) REFERENCES calendar_published_sessions(center,id));
CREATE TABLE calendar_reservations(center text NOT NULL,session_id uuid NOT NULL,kind text NOT NULL CHECK(kind IN('class','space','instructor','student')),resource_key text NOT NULL,
 starts_at timestamptz NOT NULL,ends_at timestamptz NOT NULL,released_at timestamptz,
 PRIMARY KEY(center,session_id,kind,resource_key),FOREIGN KEY(center,session_id) REFERENCES calendar_published_sessions(center,id),CHECK(starts_at<ends_at),
 EXCLUDE USING gist(center WITH =,kind WITH =,resource_key WITH =,tstzrange(starts_at,ends_at,'[)') WITH &&) WHERE(released_at IS NULL)
);
CREATE TABLE calendar_publication_preparations(center text NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),actor_id bigint NOT NULL REFERENCES accounts,plan_id uuid NOT NULL,query jsonb NOT NULL,state_hash bytea NOT NULL,expires_at timestamptz NOT NULL DEFAULT now()+interval '10 minutes',consumed_at timestamptz,PRIMARY KEY(center,id),FOREIGN KEY(center,plan_id) REFERENCES calendar_weekly_plans(center,id));
CREATE TABLE calendar_publication_commands(center text NOT NULL,actor_id bigint NOT NULL REFERENCES accounts,request_id uuid NOT NULL,fingerprint bytea NOT NULL,publication_id uuid NOT NULL,PRIMARY KEY(center,actor_id,request_id),FOREIGN KEY(center,publication_id) REFERENCES calendar_publications(center,id));
CREATE TABLE calendar_publication_events(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,center text NOT NULL,publication_id uuid NOT NULL,actor_id bigint NOT NULL REFERENCES accounts,action text NOT NULL,reason text NOT NULL,revision integer NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),FOREIGN KEY(center,publication_id) REFERENCES calendar_publications(center,id));
-- Immutable historical snapshots: only state changes are allowed after publication.
CREATE FUNCTION guard_published_snapshot() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'published history is immutable' USING ERRCODE='23514'; END IF;
 IF TG_TABLE_NAME='calendar_published_sessions' AND ((to_jsonb(OLD)->>'state')='cancelled' OR (to_jsonb(NEW)->>'state')<>'cancelled' OR (to_jsonb(OLD)->>'starts_at')::timestamptz<=now()) THEN RAISE EXCEPTION 'only future scheduled sessions may be cancelled' USING ERRCODE='23514';END IF;
 IF TG_TABLE_NAME='calendar_publications' AND ((to_jsonb(OLD)->>'status')<>'published' OR (to_jsonb(NEW)->>'status')<>'withdrawn' OR (to_jsonb(NEW)->>'revision')::int<>(to_jsonb(OLD)->>'revision')::int+1) THEN RAISE EXCEPTION 'invalid publication transition' USING ERRCODE='23514';END IF;
 IF TG_TABLE_NAME='calendar_published_sessions' AND (to_jsonb(NEW)-'state')<>(to_jsonb(OLD)-'state') THEN RAISE EXCEPTION 'session snapshot is immutable' USING ERRCODE='23514'; END IF;
 IF TG_TABLE_NAME='calendar_publications' AND (to_jsonb(NEW)-'status'-'revision')<>(to_jsonb(OLD)-'status'-'revision') THEN RAISE EXCEPTION 'publication snapshot is immutable' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER immutable_history BEFORE UPDATE OR DELETE ON calendar_publications FOR EACH ROW EXECUTE FUNCTION guard_published_snapshot();
CREATE TRIGGER immutable_history BEFORE UPDATE OR DELETE ON calendar_published_sessions FOR EACH ROW EXECUTE FUNCTION guard_published_snapshot();
CREATE FUNCTION guard_future_schedule_sources() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v jsonb; c text; key text; yr text; account_key text; offering_key text; space_key text; hit boolean:=false;
BEGIN
 IF TG_OP='UPDATE' AND NEW IS NOT DISTINCT FROM OLD THEN RETURN NEW; END IF;
 IF TG_OP='DELETE' THEN v:=to_jsonb(OLD); ELSE v:=to_jsonb(NEW); END IF;
 c:=v->>'center';key:=v->>'id';yr:=v->>'year_id';account_key:=v->>'account_id';offering_key:=v->>'offering_id';space_key:=v->>'space_id';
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
DO $$ DECLARE t text;BEGIN
 FOREACH t IN ARRAY ARRAY['centers','memberships','calendar_blackouts','student_enrollments','student_class_memberships','student_unit_selections','education_instructors','education_instructor_courses','education_offerings','education_offering_instructors','education_offering_equipment','education_spaces','education_space_equipment','education_classes','education_years','education_periods','education_catalog','education_resource_definitions'] LOOP
 EXECUTE format('CREATE TRIGGER future_schedule_guard BEFORE INSERT OR UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION guard_future_schedule_sources()',t);
 END LOOP;
END $$;
