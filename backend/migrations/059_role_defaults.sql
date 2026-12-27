-- Role defaults apply to existing and newly created memberships through effective_permissions.
INSERT INTO role_permissions(role,permission)
SELECT r.code,p.code FROM (VALUES
 ('deputy','members.view'),('deputy','education.view'),('deputy','calendar.view'),('deputy','attendance.view'),('deputy','reports.export'),
 ('teacher','education.view'),('teacher','calendar.view'),('teacher','questions.view'),('teacher','questions.design'),('teacher','attendance.view'),
 ('student','education.view'),('student','calendar.view'),('student','reports.mine'),('student','tuition.mine')
) AS r(code,permission) JOIN permissions p ON p.code=r.permission
JOIN roles role ON role.code=r.code AND role.deleted_at IS NULL
ON CONFLICT DO NOTHING;
