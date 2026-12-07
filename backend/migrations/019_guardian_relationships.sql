UPDATE permissions SET implemented=true,title='مدیریت ارتباط اولیا و هنرجویان' WHERE code='guardians.manage';
INSERT INTO permissions(code,title,category,scope,implemented) VALUES
 ('guardians.view','مشاهدهٔ ارتباط اولیا و هنرجویان','آموزش','center',true),
 ('guardians.delete','حذف و بازیابی ارتباط ولی','آموزش','center',true);
INSERT INTO role_permissions SELECT 'admin',code FROM permissions WHERE code IN('guardians.view','guardians.delete');
CREATE TABLE guardian_relationship_kinds(code text PRIMARY KEY,title text NOT NULL);
INSERT INTO guardian_relationship_kinds VALUES('father','پدر'),('mother','مادر'),('legal','سرپرست قانونی'),('other','سایر');
CREATE TABLE guardian_links(
 center text NOT NULL REFERENCES centers,id uuid NOT NULL DEFAULT gen_random_uuid(),
 guardian_id bigint NOT NULL,student_id bigint NOT NULL,kind text NOT NULL REFERENCES guardian_relationship_kinds,
 starts_on date NOT NULL,ends_on date NOT NULL,active boolean NOT NULL DEFAULT true,
 view_enrollment boolean NOT NULL DEFAULT false,view_classes boolean NOT NULL DEFAULT false,view_units boolean NOT NULL DEFAULT false,
 revision integer NOT NULL DEFAULT 1 CHECK(revision>0),deleted_at timestamptz,
 PRIMARY KEY(center,id),CHECK(guardian_id<>student_id),CHECK(starts_on<=ends_on),
 CHECK(NOT active OR view_enrollment OR view_classes OR view_units),
 FOREIGN KEY(guardian_id,center) REFERENCES memberships(account_id,center),
 FOREIGN KEY(student_id,center) REFERENCES memberships(account_id,center),
 EXCLUDE USING gist(center WITH =,guardian_id WITH =,student_id WITH =,daterange(starts_on,ends_on,'[]') WITH &&) WHERE(active AND deleted_at IS NULL)
);
CREATE INDEX guardian_links_student ON guardian_links(center,student_id,id);
CREATE TABLE guardian_commands(center text NOT NULL,actor_id bigint NOT NULL,request_id uuid NOT NULL,fingerprint bytea NOT NULL,link_id uuid NOT NULL,
 PRIMARY KEY(center,actor_id,request_id),FOREIGN KEY(center,link_id) REFERENCES guardian_links(center,id));
CREATE TABLE guardian_events(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,center text NOT NULL,link_id uuid NOT NULL,
 actor_id bigint NOT NULL REFERENCES accounts,reason text NOT NULL,before_state jsonb,after_state jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(center,link_id) REFERENCES guardian_links(center,id));
CREATE INDEX guardian_events_link ON guardian_events(center,link_id,id DESC);
CREATE TRIGGER live_references BEFORE INSERT OR UPDATE ON guardian_links FOR EACH ROW EXECUTE FUNCTION validate_live_references();
CREATE TRIGGER protect_deleted BEFORE UPDATE ON guardian_links FOR EACH ROW EXECUTE FUNCTION protect_deleted_record();
