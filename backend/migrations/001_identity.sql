CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE TABLE centers (
  slug text PRIMARY KEY, title text NOT NULL, description text NOT NULL,
  timezone text NOT NULL DEFAULT 'Asia/Tehran', position integer NOT NULL
);
CREATE TABLE accounts (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  username text UNIQUE NOT NULL, display_name text NOT NULL, password_hash text NOT NULL
);
CREATE TABLE roles (code text PRIMARY KEY, title text NOT NULL);
CREATE TABLE memberships (
  account_id bigint REFERENCES accounts, center text REFERENCES centers,
  role text NOT NULL REFERENCES roles, active boolean NOT NULL DEFAULT true,
  PRIMARY KEY (account_id, center)
);
CREATE TABLE sessions (
  token_hash bytea PRIMARY KEY, account_id bigint NOT NULL, center text NOT NULL,
  expires_at timestamptz NOT NULL,
  FOREIGN KEY(account_id,center) REFERENCES memberships ON DELETE CASCADE
);
CREATE INDEX sessions_expiry ON sessions(expires_at);
INSERT INTO centers(slug,title,description,position) VALUES
 ('school','هنرستان آرزو','کلاس‌ها، برنامهٔ درسی و آزمون‌های هنرستان',1),
 ('academy','آموزشگاه کنکور هنر','آزمون‌های آمادگی کنکور و تحلیل عملکرد داوطلب',2);
INSERT INTO roles VALUES ('admin','مدیر'),('deputy','معاون'),('teacher','دبیر'),('student','هنرجو'),('guardian','ولی');
