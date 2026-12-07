UPDATE permissions SET implemented=true,title='تعریف و مدیریت تکلیف درس تخصیص‌یافته' WHERE code='assignments.manage';
UPDATE permissions SET implemented=true,title='ثبت و اصلاح پیش‌نویس ارزیابی درس تخصیص‌یافته' WHERE code='grades.edit';
INSERT INTO permissions(code,title,category,scope,implemented) VALUES
 ('grades.publish','انتشار نمره و بازخورد درس تخصیص‌یافته','فعالیت کلاس','assigned',true),
 ('classroom.manage','مدیریت میزکار آموزشی همهٔ درس‌های مرکز','فعالیت کلاس','center',true),
 ('classroom.mine','مشاهدهٔ درس‌ها، تحویل تکلیف و نتایج منتشرشدهٔ خود','فعالیت کلاس','assigned',true);
INSERT INTO role_permissions SELECT 'admin',code FROM permissions WHERE code IN('grades.publish','classroom.manage','classroom.mine','assignments.manage','grades.edit') ON CONFLICT DO NOTHING;
INSERT INTO role_permissions(role,permission) VALUES('teacher','assignments.manage'),('teacher','grades.edit'),('teacher','grades.publish'),('student','classroom.mine') ON CONFLICT DO NOTHING;
CREATE TABLE learning_activities(
 center text NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),offering_id uuid NOT NULL,session_id uuid,
 title text NOT NULL CHECK(length(trim(title)) BETWEEN 1 AND 200),body text NOT NULL CHECK(length(body)<=12000),
 kind text NOT NULL CHECK(kind IN('assignment','assessment')),module_index integer NOT NULL CHECK(module_index BETWEEN 0 AND 5),module_title text NOT NULL DEFAULT '',
 opens_at timestamptz NOT NULL,due_at timestamptz NOT NULL,audience_on date NOT NULL,timezone text NOT NULL,
 max_score integer NOT NULL CHECK(max_score BETWEEN 1 AND 10000),weight integer NOT NULL CHECK(weight BETWEEN 1 AND 1000),allow_late boolean NOT NULL DEFAULT false,
 state text NOT NULL DEFAULT 'draft' CHECK(state IN('draft','published','cancelled','deleted')),revision integer NOT NULL DEFAULT 1,
 actor_id bigint NOT NULL REFERENCES accounts,created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(center,id),FOREIGN KEY(center,offering_id) REFERENCES education_offerings(center,id),FOREIGN KEY(center,session_id) REFERENCES calendar_published_sessions(center,id),CHECK(opens_at<due_at)
);
CREATE INDEX learning_activities_course ON learning_activities(center,offering_id,created_at DESC);
CREATE TABLE learning_audience(center text NOT NULL,activity_id uuid NOT NULL,account_id bigint NOT NULL REFERENCES accounts,student_name text NOT NULL,
 PRIMARY KEY(center,activity_id,account_id),FOREIGN KEY(center,activity_id) REFERENCES learning_activities(center,id));
CREATE TABLE learning_files(
 center text NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),activity_id uuid NOT NULL,owner_id bigint NOT NULL REFERENCES accounts,
 name text NOT NULL,mime text NOT NULL,data bytea NOT NULL CHECK(octet_length(data) BETWEEN 1 AND 10485760),created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(center,id),FOREIGN KEY(center,activity_id) REFERENCES learning_activities(center,id));
CREATE TABLE learning_activity_files(center text NOT NULL,activity_id uuid NOT NULL,file_id uuid NOT NULL,PRIMARY KEY(center,activity_id,file_id),
 FOREIGN KEY(center,activity_id) REFERENCES learning_activities(center,id),FOREIGN KEY(center,file_id) REFERENCES learning_files(center,id));
CREATE TABLE learning_submissions(
 center text NOT NULL,activity_id uuid NOT NULL,account_id bigint NOT NULL,version integer NOT NULL CHECK(version>0),body text NOT NULL CHECK(length(body)<=12000),
 submitted_at timestamptz NOT NULL DEFAULT now(),late boolean NOT NULL,
 PRIMARY KEY(center,activity_id,account_id,version),FOREIGN KEY(center,activity_id,account_id) REFERENCES learning_audience(center,activity_id,account_id));
CREATE TABLE learning_submission_files(center text NOT NULL,activity_id uuid NOT NULL,account_id bigint NOT NULL,version integer NOT NULL,file_id uuid NOT NULL,
 PRIMARY KEY(center,activity_id,account_id,version,file_id),FOREIGN KEY(center,activity_id,account_id,version) REFERENCES learning_submissions(center,activity_id,account_id,version),FOREIGN KEY(center,file_id) REFERENCES learning_files(center,id));
CREATE TABLE learning_reviews(
 center text NOT NULL,activity_id uuid NOT NULL,account_id bigint NOT NULL,revision integer NOT NULL,submission_version integer NOT NULL DEFAULT 0,
 status text NOT NULL CHECK(status IN('scored','exempt')),score integer NOT NULL CHECK(score>=0),feedback text NOT NULL CHECK(length(feedback)<=4000),
 actor_id bigint NOT NULL REFERENCES accounts,created_at timestamptz NOT NULL DEFAULT now(),released_at timestamptz,
 PRIMARY KEY(center,activity_id,account_id,revision),FOREIGN KEY(center,activity_id,account_id) REFERENCES learning_audience(center,activity_id,account_id),CHECK(status<>'exempt' OR score=0));
CREATE TABLE learning_events(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,center text NOT NULL,activity_id uuid NOT NULL,actor_id bigint NOT NULL REFERENCES accounts,action text NOT NULL,reason text NOT NULL,payload jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),FOREIGN KEY(center,activity_id) REFERENCES learning_activities(center,id));
CREATE INDEX learning_history ON learning_events(center,activity_id,id DESC);
CREATE TABLE learning_commands(center text NOT NULL,actor_id bigint NOT NULL REFERENCES accounts,request_id uuid NOT NULL,fingerprint bytea NOT NULL,response jsonb NOT NULL,PRIMARY KEY(center,actor_id,request_id));
CREATE TRIGGER immutable_history BEFORE UPDATE OR DELETE ON learning_events FOR EACH ROW EXECUTE FUNCTION attendance_history_immutable();
CREATE TRIGGER immutable_submission BEFORE UPDATE OR DELETE ON learning_submissions FOR EACH ROW EXECUTE FUNCTION attendance_history_immutable();
CREATE TRIGGER immutable_file BEFORE UPDATE OR DELETE ON learning_files FOR EACH ROW EXECUTE FUNCTION attendance_history_immutable();
CREATE FUNCTION guard_learning_review() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF TG_OP='DELETE' OR OLD.released_at IS NOT NULL OR NEW.released_at IS NULL OR (to_jsonb(OLD)-'released_at')<>(to_jsonb(NEW)-'released_at') THEN RAISE EXCEPTION 'review history is immutable' USING ERRCODE='23514'; END IF;RETURN NEW;
END $$;
CREATE TRIGGER immutable_review BEFORE UPDATE OR DELETE ON learning_reviews FOR EACH ROW EXECUTE FUNCTION guard_learning_review();
CREATE FUNCTION guard_learning_activity() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'use activity cancellation or draft archive' USING ERRCODE='23514'; END IF;
 IF OLD.state='published' AND NEW.state='published' AND NEW.due_at>OLD.due_at AND (to_jsonb(OLD)-'due_at'-'allow_late'-'revision')=(to_jsonb(NEW)-'due_at'-'allow_late'-'revision') THEN RETURN NEW; END IF;
 IF OLD.state='deleted' AND NEW.state='draft' AND (to_jsonb(OLD)-'state'-'revision')=(to_jsonb(NEW)-'state'-'revision') THEN RETURN NEW; END IF;
 IF OLD.state<>'draft' AND ((to_jsonb(OLD)-'state'-'revision')<>(to_jsonb(NEW)-'state'-'revision') OR OLD.state<>'published' OR NEW.state<>'cancelled') THEN RAISE EXCEPTION 'published activity is fixed' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER published_activity_fixed BEFORE UPDATE OR DELETE ON learning_activities FOR EACH ROW EXECUTE FUNCTION guard_learning_activity();
CREATE FUNCTION guard_learning_roster() RETURNS trigger LANGUAGE plpgsql AS $$ DECLARE v jsonb;st text; BEGIN
 v:=CASE WHEN TG_OP='DELETE' THEN to_jsonb(OLD) ELSE to_jsonb(NEW) END;
 SELECT state INTO st FROM learning_activities WHERE center=v->>'center' AND id=(v->>'activity_id')::uuid;
 IF st<>'draft' THEN RAISE EXCEPTION 'published learning audience and instructions are immutable' USING ERRCODE='23514'; END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;RETURN NEW;
END $$;
CREATE TRIGGER fixed_audience BEFORE INSERT OR UPDATE OR DELETE ON learning_audience FOR EACH ROW EXECUTE FUNCTION guard_learning_roster();
CREATE TRIGGER fixed_instructions BEFORE INSERT OR UPDATE OR DELETE ON learning_activity_files FOR EACH ROW EXECUTE FUNCTION guard_learning_roster();
CREATE FUNCTION guard_learning_identity() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF TG_TABLE_NAME='education_catalog' THEN
 IF (NEW.course_type,NEW.modules) IS DISTINCT FROM (OLD.course_type,OLD.modules) AND EXISTS(SELECT FROM learning_activities a JOIN education_offerings o ON o.center=a.center AND o.id=a.offering_id WHERE a.center=OLD.center AND o.course_id=OLD.id AND a.state IN('published','cancelled')) THEN RAISE EXCEPTION 'published learning course modules are fixed' USING ERRCODE='23514'; END IF;
 ELSE
 IF (NEW.course_id,NEW.class_id,NEW.year_id,NEW.period_id) IS DISTINCT FROM (OLD.course_id,OLD.class_id,OLD.year_id,OLD.period_id) AND EXISTS(SELECT FROM learning_activities WHERE center=OLD.center AND offering_id=OLD.id AND state IN('published','cancelled')) THEN RAISE EXCEPTION 'published learning offering identity is fixed' USING ERRCODE='23514'; END IF;
 END IF;RETURN NEW;
END $$;
CREATE TRIGGER fixed_learning_modules BEFORE UPDATE ON education_catalog FOR EACH ROW EXECUTE FUNCTION guard_learning_identity();
CREATE TRIGGER fixed_learning_offering BEFORE UPDATE ON education_offerings FOR EACH ROW EXECUTE FUNCTION guard_learning_identity();
