-- Online class (کلاس آنلاین LiveKit): hidden until the main admin enables it.
INSERT INTO permissions(code,title,category,scope,implemented) VALUES
 ('onlineclass.manage','فعال‌سازی و تنظیمات کلاس آنلاین','مدیریت سامانه','center',true),
 ('onlineclass.join','ورود به کلاس آنلاین','آموزش و برنامه‌ریزی','center',true)
ON CONFLICT(code) DO UPDATE SET title=EXCLUDED.title,category=EXCLUDED.category,scope=EXCLUDED.scope,implemented=true;

INSERT INTO role_permissions(role,permission)
SELECT 'admin',p.code FROM permissions p JOIN roles role ON role.code='admin' AND role.deleted_at IS NULL
WHERE p.code IN ('onlineclass.manage','onlineclass.join')
ON CONFLICT DO NOTHING;
INSERT INTO role_permissions(role,permission)
SELECT r.code,'onlineclass.join' FROM roles r WHERE r.code IN ('teacher','student') AND r.deleted_at IS NULL
ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS online_class_settings(
 center text PRIMARY KEY,
 enabled boolean NOT NULL DEFAULT false,
 url text NOT NULL DEFAULT '',
 api_key text NOT NULL DEFAULT '',
 api_secret_enc bytea,
 updated_by text NOT NULL DEFAULT '',
 updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS online_class_attendance(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 center text NOT NULL,
 session_id uuid,
 room text NOT NULL,
 account_id bigint NOT NULL REFERENCES accounts,
 display_name text NOT NULL,
 role text NOT NULL,
 joined_at timestamptz NOT NULL DEFAULT now(),
 left_at timestamptz
);
CREATE INDEX IF NOT EXISTS online_class_attendance_center ON online_class_attendance(center,joined_at DESC);
