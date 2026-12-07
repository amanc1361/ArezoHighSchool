CREATE TABLE education_catalog (
 center text REFERENCES centers NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(),
 kind text NOT NULL CHECK(kind IN ('course','track','grade','topic')), code text NOT NULL, title text NOT NULL,
 active boolean NOT NULL DEFAULT true, revision int NOT NULL DEFAULT 1 CHECK(revision>0),
 parent_id uuid, parent_kind text CHECK(parent_kind='course'),
 PRIMARY KEY(center,id), UNIQUE(center,id,kind), UNIQUE(center,kind,code),
 FOREIGN KEY(center,parent_id,parent_kind) REFERENCES education_catalog(center,id,kind),
 CHECK((kind='topic' AND parent_id IS NOT NULL AND parent_kind IS NOT NULL) OR (kind<>'topic' AND parent_id IS NULL AND parent_kind IS NULL))
);
CREATE TABLE education_years (
 center text REFERENCES centers NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(),
 title text NOT NULL, starts_on date NOT NULL, ends_on date NOT NULL, unit_minutes int NOT NULL CHECK(unit_minutes BETWEEN 1 AND 120),
 active boolean NOT NULL DEFAULT true, revision int NOT NULL DEFAULT 1 CHECK(revision>0),
 PRIMARY KEY(center,id), UNIQUE(center,title), CHECK(ends_on>starts_on)
);
CREATE TABLE education_periods (
 center text NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(), year_id uuid NOT NULL, title text NOT NULL,
 starts_on date NOT NULL, ends_on date NOT NULL, PRIMARY KEY(center,id), UNIQUE(center,year_id,title),
 FOREIGN KEY(center,year_id) REFERENCES education_years(center,id), CHECK(ends_on>starts_on)
);
CREATE TABLE education_curriculum (
 center text NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(), year_id uuid NOT NULL, course_id uuid NOT NULL,
 track_id uuid NOT NULL, grade_id uuid NOT NULL,
 course_kind text NOT NULL DEFAULT 'course' CHECK(course_kind='course'),
 track_kind text NOT NULL DEFAULT 'track' CHECK(track_kind='track'), grade_kind text NOT NULL DEFAULT 'grade' CHECK(grade_kind='grade'),
 theory_minutes int NOT NULL CHECK(theory_minutes>=0), practical_minutes int NOT NULL CHECK(practical_minutes>=0),
 session_minutes int[] NOT NULL CHECK(cardinality(session_minutes)>0), requirements text NOT NULL DEFAULT '',
 revision int NOT NULL DEFAULT 1 CHECK(revision>0), active boolean NOT NULL DEFAULT true,
 PRIMARY KEY(center,id), UNIQUE(center,year_id,course_id,track_id,grade_id),
 FOREIGN KEY(center,year_id) REFERENCES education_years(center,id),
 FOREIGN KEY(center,course_id,course_kind) REFERENCES education_catalog(center,id,kind),
 FOREIGN KEY(center,track_id,track_kind) REFERENCES education_catalog(center,id,kind),
 FOREIGN KEY(center,grade_id,grade_kind) REFERENCES education_catalog(center,id,kind),
 CHECK(theory_minutes+practical_minutes>0)
);
CREATE TABLE education_commands (
 center text NOT NULL REFERENCES centers, actor_id bigint NOT NULL REFERENCES accounts, request_id uuid NOT NULL,
 fingerprint bytea NOT NULL, response jsonb NOT NULL, PRIMARY KEY(center,actor_id,request_id)
);
CREATE TABLE education_audit (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, center text NOT NULL REFERENCES centers,
 actor_id bigint NOT NULL REFERENCES accounts, resource text NOT NULL, resource_id uuid NOT NULL,
 revision int NOT NULL, content jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
-- Old question versions and published exam snapshots remain intact. New versions require these references.
ALTER TABLE question_versions ADD COLUMN course_id uuid, ADD COLUMN topic_id uuid;
ALTER TABLE question_versions ADD CONSTRAINT question_course_fk FOREIGN KEY(center,course_id) REFERENCES education_catalog(center,id);
ALTER TABLE question_versions ADD CONSTRAINT question_topic_fk FOREIGN KEY(center,topic_id) REFERENCES education_catalog(center,id);
UPDATE permissions SET implemented=true WHERE code IN ('education.view','education.manage');
