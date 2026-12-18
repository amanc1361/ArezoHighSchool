INSERT INTO permissions(code,title,category,scope,implemented) VALUES
 ('notifications.approve','تأیید پیام و انتخاب گیرندگان پیش از ارسال','وظایف و پیام','center',true),
 ('attendance.daily','مشاهدهٔ روزانهٔ حضور و غیاب کل مدرسه','فعالیت کلاس','center',true)
ON CONFLICT(code) DO UPDATE SET title=EXCLUDED.title,category=EXCLUDED.category,scope=EXCLUDED.scope,implemented=true;
INSERT INTO role_permissions(role,permission) VALUES ('admin','notifications.approve'),('admin','attendance.daily') ON CONFLICT DO NOTHING;
ALTER TABLE notification_deliveries ADD COLUMN requires_approval boolean NOT NULL DEFAULT false,
 ADD COLUMN approved_by bigint REFERENCES accounts, ADD COLUMN approved_at timestamptz;
ALTER TABLE notification_deliveries DROP CONSTRAINT notification_deliveries_state_check;
ALTER TABLE notification_deliveries ADD CONSTRAINT notification_deliveries_state_check CHECK(state IN('awaiting_approval','pending','sending','available','accepted','simulated','blocked','failed','uncertain','cancelled'));
ALTER TABLE notification_deliveries ADD CONSTRAINT approval_before_dispatch CHECK(NOT requires_approval OR state NOT IN('pending','sending','available','accepted','simulated') OR (approved_at IS NOT NULL AND approved_by IS NOT NULL));
CREATE INDEX notification_approval_queue ON notification_deliveries(event_id,updated_at) WHERE state='awaiting_approval';
CREATE TABLE notification_approval_commands (
 center text NOT NULL REFERENCES centers, actor_id bigint NOT NULL REFERENCES accounts,
 request_id uuid NOT NULL, event_id uuid NOT NULL REFERENCES notification_events,
 action text NOT NULL CHECK(action IN('approve','delete')), fingerprint bytea NOT NULL,
 reason text NOT NULL, selected_ids jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(center,actor_id,request_id)
);
CREATE TRIGGER immutable_history BEFORE UPDATE OR DELETE ON notification_approval_commands FOR EACH ROW EXECUTE FUNCTION attendance_history_immutable();

-- Keep approval fail-closed even if an older worker expands a newer rule.
CREATE FUNCTION notification_require_approval() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE needs boolean;
BEGIN
 SELECT COALESCE((config->>'requiresApproval')::boolean,false) INTO needs FROM notification_events WHERE id=NEW.event_id;
 NEW.requires_approval=COALESCE(needs,false);
 IF NEW.requires_approval THEN
  NEW.state='awaiting_approval'; NEW.approved_by=NULL; NEW.approved_at=NULL;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER require_approval BEFORE INSERT ON notification_deliveries FOR EACH ROW EXECUTE FUNCTION notification_require_approval();
