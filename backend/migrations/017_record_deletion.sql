-- Business records retain their identities and audit history after deletion.
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['education_catalog','education_years','education_periods','education_curriculum','education_instructors','education_resource_definitions','education_spaces','education_classes','education_offerings','questions','question_images','exams','candidate_groups','roles','memberships','mobile_invitations','site_media'] LOOP
  EXECUTE format('ALTER TABLE %I ADD COLUMN deleted_at timestamptz',t);
 END LOOP;
END $$;
CREATE TABLE deletion_events(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 center text NOT NULL REFERENCES centers,
 actor_id bigint NOT NULL REFERENCES accounts,
 request_id uuid NOT NULL,
 resource text NOT NULL,
 record_key text NOT NULL,
 action text NOT NULL CHECK(action IN ('delete','restore')),
 title text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(center,actor_id,request_id)
);
CREATE INDEX deletion_events_record ON deletion_events(center,resource,record_key,id DESC);
INSERT INTO permissions(code,title,category,scope,implemented) VALUES
 ('education.delete','حذف و بازیابی تعاریف آموزشی','آموزش','center',true),
 ('questions.delete','حذف و بازیابی سؤال و تصویر','بانک سؤال','center',true),
 ('exams.delete','حذف و بازیابی آزمون','آزمون','center',true),
 ('members.delete','حذف و بازیابی عضویت و دعوت','هویت و دسترسی','center',true),
 ('roles.delete','حذف و بازیابی نقش سفارشی','هویت و دسترسی','center',true),
 ('groups.delete','حذف و بازیابی گروه','هویت و دسترسی','center',true),
 ('site.delete','حذف و بازیابی رسانهٔ سایت','سایت عمومی','center',true);
INSERT INTO role_permissions SELECT 'admin',code FROM permissions WHERE code LIKE '%.delete';
CREATE OR REPLACE VIEW effective_permissions AS SELECT m.account_id,m.center,p.code FROM memberships m JOIN roles r ON r.code=m.role CROSS JOIN permissions p
 WHERE m.active AND m.deleted_at IS NULL AND r.deleted_at IS NULL AND (p.code=ANY(m.grants) OR EXISTS(SELECT FROM role_permissions rp WHERE rp.role=m.role AND rp.permission=p.code));
CREATE OR REPLACE FUNCTION validate_role_center() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF NEW.deleted_at IS NULL AND NOT EXISTS(SELECT FROM roles WHERE code=NEW.role AND deleted_at IS NULL AND (center IS NULL OR center=NEW.center)) THEN
 RAISE EXCEPTION 'role is unavailable in this center' USING ERRCODE='23514'; END IF; RETURN NEW;
END $$;
-- Reject new references to deleted parents, including racing inserts. Historical
-- rows remain intact. Parent SHARE locks serialize with deletion's UPDATE lock.
CREATE FUNCTION validate_live_references() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE f record; clause text; dead boolean; parent_deleted timestamptz; rowdata jsonb := to_jsonb(NEW);
BEGIN
 IF rowdata->>'deleted_at' IS NOT NULL THEN RETURN NEW; END IF;
 FOR f IN SELECT c.confrelid::regclass AS parent,
  string_agg(format('%I::text IS NOT DISTINCT FROM %L',pa.attname,rowdata->>ca.attname),' AND ' ORDER BY k.ord) AS predicate,
  bool_and(rowdata->>ca.attname IS NOT NULL) AS complete
  FROM pg_constraint c CROSS JOIN LATERAL unnest(c.conkey,c.confkey) WITH ORDINALITY k(child,parent,ord)
  JOIN pg_attribute ca ON ca.attrelid=c.conrelid AND ca.attnum=k.child
  JOIN pg_attribute pa ON pa.attrelid=c.confrelid AND pa.attnum=k.parent
  WHERE c.contype='f' AND c.conrelid=TG_RELID AND EXISTS(SELECT FROM pg_attribute a WHERE a.attrelid=c.confrelid AND a.attname='deleted_at' AND NOT a.attisdropped)
  GROUP BY c.oid,c.confrelid
 LOOP
  IF f.complete THEN
   EXECUTE format('SELECT deleted_at FROM %s WHERE %s FOR SHARE',f.parent,f.predicate) INTO parent_deleted;
   IF parent_deleted IS NOT NULL THEN RAISE EXCEPTION 'referenced record is deleted' USING ERRCODE='23514'; END IF;
  END IF;
 END LOOP;
 RETURN NEW;
END $$;
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['education_catalog','education_years','education_periods','education_curriculum','education_instructors','education_instructor_courses','education_resource_definitions','education_spaces','education_space_equipment','education_classes','education_offerings','education_offering_instructors','education_offering_equipment','questions','question_versions','question_images','exams','exam_questions','candidate_groups','candidate_group_members','candidate_group_features','memberships','mobile_invitations'] LOOP
  EXECUTE format('CREATE TRIGGER live_references BEFORE INSERT OR UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION validate_live_references()',t);
 END LOOP;
END $$;
CREATE OR REPLACE VIEW member_feature_decisions AS
 SELECT m.center,m.account_id,f.code,f.title,
 CASE WHEN NOT m.active OR m.deleted_at IS NOT NULL THEN 'inactive'
 WHEN cf.feature IS NULL THEN 'disabled'
 WHEN i.allowed IS FALSE THEN 'individual-deny' WHEN i.allowed IS TRUE THEN 'individual-allow'
 WHEN inherited.names IS NOT NULL THEN 'group' ELSE 'unassigned' END AS reason,
 COALESCE(inherited.names,ARRAY[]::text[]) AS groups
 FROM memberships m JOIN center_policies cp ON cp.center=m.center CROSS JOIN feature_catalog f
 LEFT JOIN center_features cf ON cf.center=m.center AND cf.feature=f.code
 LEFT JOIN individual_features i ON i.center=m.center AND i.account_id=m.account_id AND i.feature=f.code
 LEFT JOIN LATERAL (SELECT array_agg(g.title ORDER BY g.title) AS names FROM candidate_groups g
 JOIN candidate_group_members gm ON (gm.center,gm.group_id)=(g.center,g.id)
 JOIN candidate_group_features gf ON (gf.center,gf.group_id)=(g.center,g.id)
 WHERE g.deleted_at IS NULL AND m.role='student' AND gm.account_id=m.account_id AND g.center=m.center AND gf.feature=f.code) inherited ON true;
CREATE FUNCTION protect_deleted_record() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF OLD.deleted_at IS NOT NULL AND coalesce(current_setting('arezo.deletion_action',true),'')<>'restore' THEN
  RAISE EXCEPTION 'deleted record must be restored explicitly' USING ERRCODE='23514';
 END IF; RETURN NEW;
END $$;
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['education_catalog','education_years','education_periods','education_curriculum','education_instructors','education_resource_definitions','education_spaces','education_classes','education_offerings','questions','question_images','exams','candidate_groups','roles','memberships','mobile_invitations','site_media'] LOOP
  EXECUTE format('CREATE TRIGGER protect_deleted BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION protect_deleted_record()',t);
 END LOOP;
END $$;
