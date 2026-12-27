-- Demo users are independent accounts in their own centers.
INSERT INTO accounts(center,username,display_name,password_hash)
SELECT v.center,v.username,v.name,crypt('Arezo-demo-1405',gen_salt('bf',10))
FROM (VALUES
 ('school','roya','رؤیا احمدی'),('academy','roya','رؤیا احمدی'),
 ('school','sara','سارا امینی'),('school','manager','مدیر نمایشی'),
 ('academy','academy-manager','مدیر آموزشگاه')
) AS v(center,username,name)
WHERE NOT EXISTS (SELECT FROM memberships m WHERE m.center=v.center AND m.username=v.username)
  AND NOT EXISTS (SELECT FROM accounts a WHERE a.center=v.center AND a.username=v.username)
ON CONFLICT DO NOTHING;
INSERT INTO memberships(account_id,center,role)
SELECT a.id,v.center,v.role FROM (VALUES
 ('roya','school','teacher'),('roya','academy','student'),('sara','school','student'),
 ('manager','school','admin'),('academy-manager','academy','admin')
) AS v(username,center,role)
JOIN accounts a ON a.center=v.center AND a.username=v.username
WHERE NOT EXISTS (SELECT FROM memberships m WHERE m.center=v.center AND m.username=v.username)
ON CONFLICT DO NOTHING;
