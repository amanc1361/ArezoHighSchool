ALTER TABLE centers ADD COLUMN candidate_groups_enabled boolean NOT NULL DEFAULT false;
UPDATE centers SET candidate_groups_enabled=true WHERE slug='academy';

CREATE TABLE feature_catalog(code text PRIMARY KEY,title text NOT NULL);
INSERT INTO feature_catalog VALUES ('exam.participate','شرکت در آزمون'),('exam.analysis','مشاهدهٔ تحلیل آموزشی');
CREATE TABLE center_policies(center text PRIMARY KEY REFERENCES centers,revision bigint NOT NULL DEFAULT 1);
INSERT INTO center_policies SELECT slug FROM centers WHERE candidate_groups_enabled;
CREATE TABLE center_features(center text REFERENCES center_policies,feature text REFERENCES feature_catalog,PRIMARY KEY(center,feature));
CREATE TABLE candidate_groups(center text REFERENCES center_policies,id uuid NOT NULL,title text NOT NULL CHECK(btrim(title)<>''),PRIMARY KEY(center,id),UNIQUE(center,title));
CREATE TABLE candidate_group_members(center text,group_id uuid,account_id bigint,
 PRIMARY KEY(center,group_id,account_id),FOREIGN KEY(center,group_id) REFERENCES candidate_groups ON DELETE CASCADE,
 FOREIGN KEY(account_id,center) REFERENCES memberships ON DELETE CASCADE);
CREATE TABLE candidate_group_features(center text,group_id uuid,feature text REFERENCES feature_catalog,
 PRIMARY KEY(center,group_id,feature),FOREIGN KEY(center,group_id) REFERENCES candidate_groups ON DELETE CASCADE);
CREATE TABLE individual_features(center text,account_id bigint,feature text REFERENCES feature_catalog,allowed boolean NOT NULL,
 PRIMARY KEY(center,account_id,feature),FOREIGN KEY(account_id,center) REFERENCES memberships ON DELETE CASCADE);
CREATE TABLE policy_changes(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,center text REFERENCES center_policies,
 revision bigint NOT NULL,actor text NOT NULL,changed_at timestamptz NOT NULL DEFAULT now(),before_state jsonb NOT NULL,after_state jsonb NOT NULL,UNIQUE(center,revision));

CREATE VIEW member_feature_decisions AS
 SELECT m.center,m.account_id,f.code,f.title,
 CASE WHEN NOT m.active THEN 'inactive'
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
 WHERE m.role='student' AND gm.account_id=m.account_id AND g.center=m.center AND gf.feature=f.code) inherited ON true;
CREATE FUNCTION leave_candidate_groups() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD.role='student' AND NEW.role<>'student' THEN
  DELETE FROM candidate_group_members WHERE center=NEW.center AND account_id=NEW.account_id;
  IF FOUND THEN UPDATE center_policies SET revision=revision+1 WHERE center=NEW.center; END IF;
 END IF;
 RETURN NULL;
END;
$$;
CREATE TRIGGER candidate_role_change AFTER UPDATE OF role ON memberships
 FOR EACH ROW EXECUTE FUNCTION leave_candidate_groups();
