-- سه اختیار ساخته‌نشده به تصمیم مدیر سامانه حذف می‌شوند و ساخته هم نمی‌شوند:
-- ارسال پیام، ارسال پیام انبوه و بازبینی و تأیید سؤال.
-- اول اعطاهای موجود پاک می‌شوند تا روی سروری که این اختیارها به کسی داده
-- شده‌اند هم بدون خطای کلید خارجی یا اعتبارسنجی اعمال شود.
UPDATE memberships
SET grants = ARRAY(
  SELECT g FROM unnest(grants) g
  WHERE g NOT IN ('messages.send', 'messages.bulk', 'questions.review')
)
WHERE grants && ARRAY['messages.send', 'messages.bulk', 'questions.review'];

DELETE FROM role_permissions
WHERE permission IN ('messages.send', 'messages.bulk', 'questions.review');

UPDATE role_history
SET permissions = ARRAY(
  SELECT p FROM unnest(permissions) p
  WHERE p NOT IN ('messages.send', 'messages.bulk', 'questions.review')
)
WHERE permissions && ARRAY['messages.send', 'messages.bulk', 'questions.review'];

DELETE FROM permissions
WHERE code IN ('messages.send', 'messages.bulk', 'questions.review');

-- دیگر هیچ اختیاری «فاز آینده» نیست؛ ستون implemented مصرفی ندارد.
ALTER TABLE permissions DROP COLUMN implemented;
