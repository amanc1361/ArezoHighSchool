-- Online class recording (ضبط کلاس آنلاین LiveKit Egress): the main admin
-- enables recording separately; only the session teacher (or admin) records.
-- Files live in the shared "recordings" Docker volume (MP4 can be far larger
-- than the 20 MB educational-file limit), listed with permission-checked
-- download in the online-class page for members of that class session.
INSERT INTO permissions(code,title,category,scope,implemented) VALUES
 ('onlineclass.record','ضبط کلاس آنلاین','آموزش و برنامه‌ریزی','center',true)
ON CONFLICT(code) DO UPDATE SET title=EXCLUDED.title,category=EXCLUDED.category,scope=EXCLUDED.scope,implemented=true;

INSERT INTO role_permissions(role,permission)
SELECT r.code,'onlineclass.record' FROM roles r
WHERE r.code IN ('admin','teacher') AND r.deleted_at IS NULL
ON CONFLICT DO NOTHING;

ALTER TABLE online_class_settings
 ADD COLUMN IF NOT EXISTS recording_enabled boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS online_class_recordings(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 center text NOT NULL,
 session_id uuid,
 room text NOT NULL,
 title text NOT NULL DEFAULT '',
 class_title text NOT NULL DEFAULT '',
 egress_id text NOT NULL DEFAULT '',
 file_name text NOT NULL,
 status text NOT NULL DEFAULT 'starting'
   CHECK (status IN ('starting','recording','stopping','ready','failed')),
 size bigint NOT NULL DEFAULT 0,
 duration_seconds bigint NOT NULL DEFAULT 0,
 error text NOT NULL DEFAULT '',
 started_by bigint NOT NULL REFERENCES accounts,
 started_at timestamptz NOT NULL DEFAULT now(),
 ended_at timestamptz
);
CREATE INDEX IF NOT EXISTS online_class_recordings_center
 ON online_class_recordings(center,started_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS online_class_recordings_one_active
 ON online_class_recordings(center,room)
 WHERE status IN ('starting','recording','stopping');
