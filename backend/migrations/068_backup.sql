-- Backup system (پشتیبان‌گیری): database dump + uploaded files archive.
-- Only the system manager (admin role) may use it.
INSERT INTO permissions(code,title,category,scope,implemented) VALUES
 ('system.backup','پشتیبان‌گیری و بازیابی سامانه','مدیریت سامانه','center',true)
ON CONFLICT(code) DO UPDATE SET title=EXCLUDED.title,category=EXCLUDED.category,scope=EXCLUDED.scope,implemented=true;

INSERT INTO role_permissions(role,permission)
SELECT 'admin',p.code FROM permissions p
JOIN roles role ON role.code='admin' AND role.deleted_at IS NULL
WHERE p.code='system.backup'
ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS backup_settings(
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 enabled boolean NOT NULL DEFAULT true,
 hour integer NOT NULL DEFAULT 2 CHECK(hour BETWEEN 0 AND 23),
 retention integer NOT NULL DEFAULT 14 CHECK(retention BETWEEN 1 AND 365),
 updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO backup_settings(singleton) VALUES(true) ON CONFLICT DO NOTHING;
