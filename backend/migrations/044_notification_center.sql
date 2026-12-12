UPDATE permissions SET implemented=true,scope='center',title='مدیریت قواعد و تاریخچهٔ اعلان مرکز' WHERE code='notifications.manage';
INSERT INTO role_permissions(role,permission) VALUES('admin','notifications.manage') ON CONFLICT DO NOTHING;
CREATE TABLE notification_catalog(kind text PRIMARY KEY,title text NOT NULL,category text NOT NULL,scope text NOT NULL CHECK(scope IN('attendance','learning','classes','enrollment','exam')));
INSERT INTO notification_catalog VALUES
('attendance.finalized','نهایی‌شدن دفتر حضور','حضور و غیاب','attendance'),('attendance.reopened','بازگشایی دفتر حضور','حضور و غیاب','attendance'),
('activity.published','انتشار تکلیف یا ارزیابی','فعالیت کلاس','learning'),('activity.cancelled','لغو تکلیف یا ارزیابی','فعالیت کلاس','learning'),
('submission.received','دریافت نسخهٔ تحویل هنرجو','فعالیت کلاس','learning'),('grade.released','انتشار نمره و بازخورد','فعالیت کلاس','learning'),
('session.cancelled','لغو جلسه','برنامهٔ آموزشی','classes'),('session.rescheduled','جابه‌جایی جلسه','برنامهٔ آموزشی','classes'),('session.makeup','جلسهٔ جبرانی','برنامهٔ آموزشی','classes'),
('enrollment.changed','تغییر ثبت‌نام هنرجو','ثبت‌نام','enrollment'),('exam.published','انتشار آزمون برای داوطلبان','آزمون','exam'),('exam.submitted','ثبت نهایی پاسخ‌برگ آزمون','آزمون','exam'),('exam.result','انتشار کارنامهٔ آزمون','آزمون','exam');
CREATE TABLE notification_rules(center text NOT NULL REFERENCES centers,kind text NOT NULL REFERENCES notification_catalog,revision integer NOT NULL CHECK(revision>0),config jsonb NOT NULL,updated_by bigint NOT NULL REFERENCES accounts,updated_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(center,kind));
CREATE TABLE notification_rule_history(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,center text NOT NULL,kind text NOT NULL,revision integer NOT NULL,config jsonb NOT NULL,actor_id bigint NOT NULL REFERENCES accounts,request_id uuid NOT NULL,fingerprint bytea NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),UNIQUE(center,kind,revision),UNIQUE(center,actor_id,request_id));
CREATE TRIGGER immutable_history BEFORE UPDATE OR DELETE ON notification_rule_history FOR EACH ROW EXECUTE FUNCTION attendance_history_immutable();
CREATE TABLE notification_events(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),center text NOT NULL REFERENCES centers,kind text NOT NULL REFERENCES notification_catalog,source_key text NOT NULL,entity_id uuid NOT NULL,subject_id bigint REFERENCES accounts,rule_revision integer NOT NULL,config jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),expanded boolean NOT NULL DEFAULT false,UNIQUE(center,kind,source_key));
CREATE TABLE notification_targets(event_id uuid NOT NULL REFERENCES notification_events,account_id bigint NOT NULL REFERENCES accounts,audience text NOT NULL CHECK(audience IN('student','teacher')),PRIMARY KEY(event_id,account_id,audience));
CREATE TABLE notification_deliveries(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),event_id uuid NOT NULL REFERENCES notification_events,account_id bigint NOT NULL REFERENCES accounts,audience text NOT NULL,subject_id bigint REFERENCES accounts,channel text NOT NULL CHECK(channel IN('inapp','sms')),state text NOT NULL DEFAULT 'pending' CHECK(state IN('pending','sending','available','accepted','simulated','blocked','failed','uncertain','cancelled')),title text NOT NULL,body text NOT NULL,due_at timestamptz NOT NULL,expires_at timestamptz NOT NULL,attempts integer NOT NULL DEFAULT 0,read_at timestamptz,provider_id text NOT NULL DEFAULT '',detail text NOT NULL DEFAULT '',updated_at timestamptz NOT NULL DEFAULT now(),UNIQUE NULLS NOT DISTINCT(event_id,account_id,channel,audience,subject_id));
CREATE INDEX notification_pending ON notification_deliveries(due_at) WHERE state='pending';
CREATE INDEX notification_inbox ON notification_deliveries(account_id,updated_at DESC) WHERE channel='inapp';
CREATE TABLE notification_delivery_history(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,delivery_id uuid NOT NULL REFERENCES notification_deliveries,state text NOT NULL,detail text NOT NULL,created_at timestamptz NOT NULL DEFAULT now());
CREATE TRIGGER immutable_history BEFORE UPDATE OR DELETE ON notification_delivery_history FOR EACH ROW EXECUTE FUNCTION attendance_history_immutable();

-- Capture only enabled rules at event time. No later rule activation can replay history.
CREATE FUNCTION notification_capture(c text,k text,source text,entity uuid,subject bigint DEFAULT NULL) RETURNS void LANGUAGE plpgsql AS $$
DECLARE ev uuid; cfg jsonb; rev integer;
BEGIN
 SELECT config,revision INTO cfg,rev FROM notification_rules WHERE center=c AND kind=k;
 IF cfg IS NULL OR NOT COALESCE((cfg->>'enabled')::boolean,false) THEN RETURN; END IF;
 INSERT INTO notification_events(center,kind,source_key,entity_id,subject_id,rule_revision,config) VALUES(c,k,source,entity,subject,rev,cfg) ON CONFLICT DO NOTHING RETURNING id INTO ev;
 IF ev IS NULL THEN RETURN; END IF;
 IF k LIKE 'attendance.%' OR k LIKE 'session.%' THEN
  INSERT INTO notification_targets SELECT ev,account_id,'student' FROM calendar_published_students WHERE center=c AND session_id=entity AND (subject IS NULL OR account_id=subject) AND (k<>'attendance.finalized' OR EXISTS(SELECT FROM attendance_marks m WHERE m.center=c AND m.session_id=entity AND m.account_id=calendar_published_students.account_id AND cfg->'attendanceStatuses' ? m.status));
  INSERT INTO notification_targets SELECT ev,account_id,'teacher' FROM calendar_published_instructors WHERE center=c AND session_id=entity;
 ELSIF k IN('activity.published','activity.cancelled','submission.received','grade.released') THEN
  INSERT INTO notification_targets SELECT ev,account_id,'student' FROM learning_audience WHERE center=c AND activity_id=entity AND (subject IS NULL OR account_id=subject);
  INSERT INTO notification_targets SELECT DISTINCT ev,i.account_id,'teacher' FROM education_offering_instructors i JOIN learning_activities a ON a.center=i.center AND a.offering_id=i.offering_id WHERE a.center=c AND a.id=entity;
 ELSIF k='exam.published' THEN
  INSERT INTO notification_targets SELECT ev,p.account_id,'student' FROM exams x CROSS JOIN LATERAL exam_audience_members(x.center,x.content) p WHERE x.center=c AND x.id=entity;
 ELSIF subject IS NOT NULL THEN
  INSERT INTO notification_targets VALUES(ev,subject,'student');
 END IF;
END $$;
CREATE FUNCTION notification_capture_attendance() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 PERFORM notification_capture(NEW.center,NEW.kind,NEW.source_event_id::text,NEW.session_id); RETURN NEW;
END $$;
CREATE TRIGGER notification_capture AFTER INSERT ON attendance_notification_outbox FOR EACH ROW EXECUTE FUNCTION notification_capture_attendance();
CREATE FUNCTION notification_capture_activity() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF NEW.state='published' AND OLD.state='draft' THEN PERFORM notification_capture(NEW.center,'activity.published',NEW.id::text||':'||NEW.revision,NEW.id);
 ELSIF NEW.state='cancelled' AND OLD.state='published' THEN PERFORM notification_capture(NEW.center,'activity.cancelled',NEW.id::text||':'||NEW.revision,NEW.id); END IF; RETURN NEW;
END $$;
-- Activity roster is inserted before publication in the domain transaction.
CREATE TRIGGER notification_capture AFTER UPDATE ON learning_activities FOR EACH ROW EXECUTE FUNCTION notification_capture_activity();
CREATE FUNCTION notification_capture_submission() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 PERFORM notification_capture(NEW.center,'submission.received',NEW.activity_id::text||':'||NEW.account_id||':'||NEW.version,NEW.activity_id,NEW.account_id); RETURN NEW;
END $$;
CREATE TRIGGER notification_capture AFTER INSERT ON learning_submissions FOR EACH ROW EXECUTE FUNCTION notification_capture_submission();
CREATE FUNCTION notification_capture_grade() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF NEW.released_at IS NOT NULL AND OLD.released_at IS NULL THEN PERFORM notification_capture(NEW.center,'grade.released',NEW.activity_id::text||':'||NEW.account_id||':'||NEW.revision,NEW.activity_id,NEW.account_id); END IF; RETURN NEW;
END $$;
CREATE TRIGGER notification_capture AFTER UPDATE ON learning_reviews FOR EACH ROW EXECUTE FUNCTION notification_capture_grade();
CREATE FUNCTION notification_capture_session() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 PERFORM notification_capture(NEW.center,CASE NEW.action WHEN 'cancel' THEN 'session.cancelled' WHEN 'reschedule' THEN 'session.rescheduled' ELSE 'session.makeup' END,NEW.id::text,NEW.source_id); RETURN NEW;
END $$;
CREATE TRIGGER notification_capture AFTER INSERT ON calendar_session_changes FOR EACH ROW EXECUTE FUNCTION notification_capture_session();
CREATE FUNCTION notification_capture_enrollment() RETURNS trigger LANGUAGE plpgsql AS $$ DECLARE student bigint; BEGIN
 SELECT account_id INTO student FROM student_enrollments WHERE center=NEW.center AND id=NEW.enrollment_id;
 PERFORM notification_capture(NEW.center,'enrollment.changed',NEW.id::text,NEW.enrollment_id,student); RETURN NEW;
END $$;
CREATE TRIGGER notification_capture AFTER INSERT ON enrollment_events FOR EACH ROW EXECUTE FUNCTION notification_capture_enrollment();
CREATE FUNCTION notification_capture_exam_result() RETURNS trigger LANGUAGE plpgsql AS $$ DECLARE student bigint; BEGIN
 SELECT a.account_id INTO student FROM marking_sheets s JOIN exam_attempts a ON a.center=s.center AND a.id=s.attempt_id WHERE s.center=NEW.center AND s.id=NEW.sheet_id;
 PERFORM notification_capture(NEW.center,'exam.result',NEW.sheet_id::text||':'||NEW.version,NEW.sheet_id,student); RETURN NEW;
END $$;
CREATE TRIGGER notification_capture AFTER INSERT ON marking_releases FOR EACH ROW EXECUTE FUNCTION notification_capture_exam_result();
-- Recheck access for inbox reads and immediately before each dispatch.
CREATE FUNCTION notification_recipient_allowed(ev uuid,who bigint,aud text,subject bigint) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS(SELECT FROM notification_events e JOIN notification_catalog k ON k.kind=e.kind JOIN centers c ON c.slug=e.center JOIN memberships m ON m.center=e.center AND m.account_id=who WHERE e.id=ev AND m.active AND m.deleted_at IS NULL AND (
 (aud='admin' AND EXISTS(SELECT FROM effective_permissions p WHERE p.center=e.center AND p.account_id=who AND p.code='notifications.manage')) OR
 (aud IN('student','teacher') AND EXISTS(SELECT FROM notification_targets t WHERE t.event_id=e.id AND t.account_id=who AND t.audience=aud) AND (aud<>'teacher' OR EXISTS(SELECT FROM effective_permissions p WHERE p.center=e.center AND p.account_id=who AND p.code IN('attendance.record','attendance.manage','assignments.manage','classroom.manage','grades.publish'))) AND (e.kind<>'exam.published' OR EXISTS(SELECT FROM exams x CROSS JOIN LATERAL exam_audience_members(x.center,x.content) eligible WHERE x.center=e.center AND x.id=e.entity_id AND eligible.account_id=who))) OR
 (aud='guardian' AND EXISTS(SELECT FROM guardian_links g JOIN memberships sm ON sm.center=g.center AND sm.account_id=g.student_id WHERE g.center=e.center AND g.guardian_id=who AND g.student_id=subject AND g.active AND g.deleted_at IS NULL AND sm.active AND sm.deleted_at IS NULL
 AND (now() AT TIME ZONE c.timezone)::date BETWEEN g.starts_on AND g.ends_on AND (e.created_at AT TIME ZONE c.timezone)::date BETWEEN g.starts_on AND g.ends_on
 AND CASE k.scope WHEN 'attendance' THEN g.view_attendance WHEN 'learning' THEN g.view_learning WHEN 'classes' THEN g.view_classes WHEN 'enrollment' THEN g.view_enrollment ELSE false END))
 ));
$$;
CREATE FUNCTION notification_event_current(ev uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS(SELECT FROM notification_events e WHERE e.id=ev AND CASE
 WHEN e.kind LIKE 'attendance.%' THEN EXISTS(SELECT FROM attendance_registers r WHERE r.center=e.center AND r.session_id=e.entity_id AND r.revision=(SELECT o.revision FROM attendance_notification_outbox o WHERE o.center=e.center AND o.source_event_id::text=e.source_key))
 WHEN e.kind IN('activity.published','submission.received','grade.released') THEN EXISTS(SELECT FROM learning_activities a WHERE a.center=e.center AND a.id=e.entity_id AND a.state='published')
 ELSE true END);
$$;
CREATE TABLE notification_admin_commands(center text NOT NULL,actor_id bigint NOT NULL REFERENCES accounts,request_id uuid NOT NULL,delivery_id uuid NOT NULL REFERENCES notification_deliveries,action text NOT NULL,reason text NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(center,actor_id,request_id));
CREATE TRIGGER immutable_history BEFORE UPDATE OR DELETE ON notification_admin_commands FOR EACH ROW EXECUTE FUNCTION attendance_history_immutable();

CREATE FUNCTION notification_capture_exam() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF NEW.action='publish' THEN PERFORM notification_capture(NEW.center,'exam.published',NEW.id::text,NEW.exam_id); END IF; RETURN NEW;
END $$;
CREATE TRIGGER notification_capture AFTER INSERT ON exam_audit FOR EACH ROW EXECUTE FUNCTION notification_capture_exam();
CREATE FUNCTION notification_capture_attempt() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF NEW.submitted_at IS NOT NULL AND OLD.submitted_at IS NULL THEN PERFORM notification_capture(NEW.center,'exam.submitted',NEW.id::text,NEW.id,NEW.account_id); END IF; RETURN NEW;
END $$;
CREATE TRIGGER notification_capture AFTER UPDATE ON exam_attempts FOR EACH ROW EXECUTE FUNCTION notification_capture_attempt();
