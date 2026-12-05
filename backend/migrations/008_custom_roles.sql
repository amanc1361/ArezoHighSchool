ALTER TABLE roles ADD COLUMN center text REFERENCES centers;
ALTER TABLE mobile_invitations ADD COLUMN role text NOT NULL DEFAULT 'student' REFERENCES roles;
CREATE UNIQUE INDEX role_center_title ON roles(center,title);
INSERT INTO permissions(code,title,category,scope,implemented) VALUES('roles.manage','تعریف نقش و اختیارهای آن','هویت و دسترسی','center',true);
INSERT INTO role_permissions VALUES('admin','roles.manage');
CREATE FUNCTION validate_role_center() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS(SELECT FROM roles WHERE code=NEW.role AND (center IS NULL OR center=NEW.center)) THEN
 RAISE EXCEPTION 'role belongs to another center' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END;
$$;
CREATE TRIGGER membership_role_center BEFORE INSERT OR UPDATE ON memberships FOR EACH ROW EXECUTE FUNCTION validate_role_center();
CREATE TRIGGER invitation_role_center BEFORE INSERT OR UPDATE ON mobile_invitations FOR EACH ROW EXECUTE FUNCTION validate_role_center();
CREATE TABLE role_history(role text PRIMARY KEY REFERENCES roles ON DELETE CASCADE,actor text NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),permissions text[] NOT NULL);
