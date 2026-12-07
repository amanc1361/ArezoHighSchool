INSERT INTO permissions(code,title,category,scope,implemented) VALUES
 ('attendance.view','مشاهدهٔ دفتر جلسات مرکز','حضور و غیاب','center',true),
 ('attendance.manage','ثبت و نهایی‌سازی دفتر جلسات مرکز','حضور و غیاب','center',true),
 ('attendance.reopen','بازگشایی دفتر نهایی با دلیل','حضور و غیاب','center',true),
 ('attendance.record','مشاهده و ثبت دفتر جلسات تخصیص‌یافتهٔ خود','حضور و غیاب','assigned',true) ON CONFLICT(code) DO UPDATE SET title=EXCLUDED.title,category=EXCLUDED.category,scope=EXCLUDED.scope,implemented=true;
INSERT INTO role_permissions SELECT 'admin',code FROM permissions WHERE code IN('attendance.view','attendance.manage','attendance.reopen','attendance.record') ON CONFLICT DO NOTHING;
INSERT INTO role_permissions(role,permission) VALUES('teacher','attendance.record') ON CONFLICT DO NOTHING;
CREATE TABLE attendance_registers(
 center text NOT NULL,session_id uuid NOT NULL,revision integer NOT NULL DEFAULT 0 CHECK(revision>=0),
 state text NOT NULL DEFAULT 'draft' CHECK(state IN('draft','finalized')),outcome text NOT NULL DEFAULT '' CHECK(outcome IN('','held','not_held')),
 updated_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(center,session_id),
 FOREIGN KEY(center,session_id) REFERENCES calendar_published_sessions(center,id),
 CHECK((state='draft' AND outcome='') OR (state='finalized' AND outcome<>''))
);
CREATE TABLE attendance_marks(
 center text NOT NULL,session_id uuid NOT NULL,account_id bigint NOT NULL,student_name text NOT NULL,
 status text NOT NULL DEFAULT 'unmarked' CHECK(status IN('unmarked','present','absent','late','excused')),
 late_minutes integer NOT NULL DEFAULT 0 CHECK(late_minutes>=0),note text NOT NULL DEFAULT '' CHECK(length(note)<=500),
 PRIMARY KEY(center,session_id,account_id),FOREIGN KEY(center,session_id) REFERENCES attendance_registers(center,session_id),
 FOREIGN KEY(center,session_id,account_id) REFERENCES calendar_published_students(center,session_id,account_id),
 CHECK((status='late' AND late_minutes>0) OR (status<>'late' AND late_minutes=0))
);
CREATE TABLE attendance_events(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,center text NOT NULL,session_id uuid NOT NULL,actor_id bigint NOT NULL REFERENCES accounts,
 action text NOT NULL CHECK(action IN('save','finalize','reopen')),reason text NOT NULL,revision integer NOT NULL,
 changes jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),FOREIGN KEY(center,session_id) REFERENCES attendance_registers(center,session_id)
);
CREATE TABLE attendance_commands(
 center text NOT NULL,session_id uuid NOT NULL,actor_id bigint NOT NULL REFERENCES accounts,request_id uuid NOT NULL,fingerprint bytea NOT NULL,revision integer NOT NULL,
 PRIMARY KEY(center,actor_id,request_id),FOREIGN KEY(center,session_id) REFERENCES attendance_registers(center,session_id)
);
CREATE FUNCTION attendance_history_immutable() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 RAISE EXCEPTION 'attendance history cannot be deleted or rewritten' USING ERRCODE='23514';
END $$;
CREATE TRIGGER immutable_history BEFORE UPDATE OR DELETE ON attendance_events FOR EACH ROW EXECUTE FUNCTION attendance_history_immutable();
CREATE TRIGGER retain_register BEFORE DELETE ON attendance_registers FOR EACH ROW EXECUTE FUNCTION attendance_history_immutable();
