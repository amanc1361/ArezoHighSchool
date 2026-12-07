ALTER TABLE exams ADD COLUMN scoring jsonb NOT NULL DEFAULT '{"version":1,"method":"full-credit","wrong100":0,"blank100":0}';
