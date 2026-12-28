-- Shared educational files (فایل‌های آموزشی): manager/deputy/teacher upload a
-- file (PDF, image, Word, Excel, PowerPoint; max 20 MB) and share it with one
-- or more classes; students of those classes (and their guardians) download.
-- File bytes live in the database like site_media, so the existing database
-- volume is the server storage and backups cover the files too.
INSERT INTO permissions(code,title,category,scope,implemented) VALUES
 ('files.view','مشاهدهٔ فایل‌های آموزشی','آموزش','center',true),
 ('files.upload','بارگذاری فایل آموزشی','آموزش','center',true),
 ('files.manage','مدیریت همهٔ فایل‌های آموزشی','آموزش','center',true)
ON CONFLICT(code) DO UPDATE SET title=EXCLUDED.title,category=EXCLUDED.category,scope=EXCLUDED.scope,implemented=true;

INSERT INTO role_permissions(role,permission)
SELECT r.code,p.code FROM (VALUES
 ('admin','files.view'),('admin','files.upload'),('admin','files.manage'),
 ('deputy','files.view'),('deputy','files.upload'),
 ('teacher','files.view'),('teacher','files.upload'),
 ('student','files.view'),
 ('guardian','files.view')
) AS r(code,permission) JOIN permissions p ON p.code=r.permission
JOIN roles role ON role.code=r.code AND role.deleted_at IS NULL
ON CONFLICT DO NOTHING;

CREATE TABLE shared_files (
 center text NOT NULL REFERENCES centers,
 id uuid NOT NULL DEFAULT gen_random_uuid(),
 title text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 200),
 description text NOT NULL DEFAULT '' CHECK (length(description) <= 2000),
 file_name text NOT NULL CHECK (length(file_name) BETWEEN 1 AND 255),
 mime text NOT NULL,
 size bigint NOT NULL CHECK (size BETWEEN 1 AND 20971520),
 data bytea NOT NULL,
 created_by bigint NOT NULL REFERENCES accounts,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (center,id)
);
CREATE INDEX shared_files_center_created ON shared_files(center,created_at DESC);
CREATE INDEX shared_files_owner ON shared_files(center,created_by,created_at DESC);

CREATE TABLE shared_file_classes (
 center text NOT NULL,
 file_id uuid NOT NULL,
 class_id uuid NOT NULL,
 PRIMARY KEY (center,file_id,class_id),
 FOREIGN KEY (center,file_id) REFERENCES shared_files(center,id) ON DELETE CASCADE,
 FOREIGN KEY (center,class_id) REFERENCES education_classes(center,id)
);
CREATE INDEX shared_file_classes_class ON shared_file_classes(center,class_id,file_id);
