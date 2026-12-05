INSERT INTO accounts(username,display_name,password_hash)
VALUES ('roya','رؤیا احمدی',crypt('Arezo-demo-1405',gen_salt('bf',10))),
       ('sara','سارا امینی',crypt('Arezo-demo-1405',gen_salt('bf',10)))
ON CONFLICT DO NOTHING;
INSERT INTO memberships(account_id,center,role)
SELECT a.id,v.center,v.role FROM (VALUES
 ('roya','school','teacher'),('roya','academy','student'),('sara','school','student')
) AS v(username,center,role) JOIN accounts a USING(username) ON CONFLICT DO NOTHING;
INSERT INTO accounts(username,display_name,password_hash)
VALUES ('manager','مدیر نمایشی',crypt('Arezo-demo-1405',gen_salt('bf',10))) ON CONFLICT DO NOTHING;
INSERT INTO memberships(account_id,center,role)
SELECT id,'school','admin' FROM accounts WHERE username='manager' ON CONFLICT DO NOTHING;
INSERT INTO accounts(username,display_name,password_hash)
VALUES ('academy-manager','مدیر آموزشگاه',crypt('Arezo-demo-1405',gen_salt('bf',10))) ON CONFLICT DO NOTHING;
INSERT INTO memberships(account_id,center,role)
SELECT id,'academy','admin' FROM accounts WHERE username='academy-manager' ON CONFLICT DO NOTHING;
