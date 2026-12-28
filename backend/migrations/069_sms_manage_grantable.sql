-- SMS panel settings/templates must be grantable from access management,
-- not only via the SMS_ADMIN_USERNAME server setting (kept as fallback).
UPDATE permissions SET scope='center',implemented=true,
 title='تنظیمات پنل پیامک و قالب‌های پیامکی' WHERE code='sms.manage';
INSERT INTO role_permissions(role,permission)
SELECT 'admin',p.code FROM permissions p
JOIN roles role ON role.code='admin' AND role.deleted_at IS NULL
WHERE p.code='sms.manage' ON CONFLICT DO NOTHING;
