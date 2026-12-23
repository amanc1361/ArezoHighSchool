INSERT INTO permissions(code,title,category,scope,implemented) VALUES('site.messages','مشاهده و پیگیری پیام‌های سایت مرکز','سایت عمومی','center',true) ON CONFLICT(code) DO UPDATE SET implemented=true;
INSERT INTO role_permissions(role,permission) VALUES('admin','site.messages') ON CONFLICT DO NOTHING;
CREATE TABLE site_messages (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),center text NOT NULL REFERENCES centers,
 request_id uuid NOT NULL,name text NOT NULL,email text NOT NULL,phone text NOT NULL,body text NOT NULL,
 fingerprint bytea NOT NULL,state text NOT NULL DEFAULT 'new' CHECK(state IN('new','read','closed')),
 revision integer NOT NULL DEFAULT 1,created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(center,request_id)
);
CREATE INDEX site_message_inbox ON site_messages(center,created_at DESC);
CREATE TABLE site_message_limits(center text NOT NULL REFERENCES centers,bucket text NOT NULL,window_start timestamptz NOT NULL DEFAULT now(),used integer NOT NULL DEFAULT 0,PRIMARY KEY(center,bucket));
CREATE TABLE site_message_actions (
 center text NOT NULL REFERENCES centers,actor_id bigint NOT NULL REFERENCES accounts,request_id uuid NOT NULL,
 message_id uuid NOT NULL REFERENCES site_messages,fingerprint bytea NOT NULL,state text NOT NULL,revision integer NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(center,actor_id,request_id)
);
CREATE TRIGGER immutable_history BEFORE UPDATE OR DELETE ON site_message_actions FOR EACH ROW EXECUTE FUNCTION attendance_history_immutable();
