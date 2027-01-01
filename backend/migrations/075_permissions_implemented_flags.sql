-- پرچم implemented این اختیارها کهنه مانده بود؛ قابلیت هر کدام ساخته شده است:
-- پاسخ به اعتراض (037 و AppealPanel)، مشاهده/ساخت/انتشار برنامه و لغو و جبرانی
-- (برنامهٔ هفتگی، انتشار و اصلاح جلسات)، ورود و خروجی سؤال از Word.
-- ارسال پیام، ارسال پیام انبوه و بازبینی و تأیید سؤال هنوز ساخته نشده‌اند و
-- پرچمشان false می‌ماند.
UPDATE permissions SET implemented=true WHERE code IN (
  'appeals.resolve',
  'calendar.view',
  'calendar.plan',
  'calendar.publish',
  'sessions.manage',
  'questions.import',
  'questions.export'
);
