import { PageHeader } from "../../../../features/workspace/PageHeader";
import { PhoneFlow } from "../../../../features/identity/PhoneFlow";
import { FeatureDecisions } from "../../../../features/identity/FeatureDecisions";
import Link from "next/link";
import { currentWorkspace } from "../../../../features/identity/server";

export default async function WorkspacePage({
  params,
}: {
  params: Promise<{ center: string }>;
}) {
  const { center } = await params;
  const workspace = await currentWorkspace(center);
  if (!workspace)
    return (
      <section className="card stack">
        <h1>ورود به مرکز لازم است</h1>
        <p>نشست یا دسترسی شما به این میز کار معتبر نیست.</p>
        <Link href="/login">بازگشت به انتخاب مرکز</Link>
      </section>
    );

  const base = "/workspace/" + encodeURIComponent(center);
  return (
    <section className="stack">
      <PageHeader
        title={
          workspace.role === "admin"
            ? "پیشخوان مدیریت"
            : "میز کار " + workspace.roleTitle
        }
        description={
          "سلام " +
          workspace.name +
          "، به " +
          workspace.center.title +
          " خوش آمدید."
        }
      />
      <div className="workspace-banner">
        <img src="/assets/art.webp" alt="نقاشی روستای زیر ماه" />
        <div>
          <h2>
            {workspace.role === "guardian"
              ? "پیگیری آموزش فرزندان"
              : "مدیریت آموزش"}
          </h2>
          <p>
            {workspace.role === "guardian"
              ? "اطلاعات آموزشی فرزندتان را در محدودهٔ ارتباط ثبت‌شده مشاهده کنید."
              : "دسترسی‌های مرکز و حساب‌های هنرجویان را مدیریت کنید."}
          </p>
        </div>
      </div>
      {workspace.role === "admin" && (
        <div className="workspace-actions">
          <Link href={base + "/members"}>
            <strong>مدیریت اعضای مرکز</strong>
            <span>حساب‌ها، نقش‌ها و اختیارهای مستقل</span>
          </Link>
          {workspace.candidateGroups && (
            <Link href={base + "/groups"}>
              <strong>گروه‌ها و دسترسی داوطلبان</strong>
              <span>گروه‌بندی و امکانات آموزشی</span>
            </Link>
          )}
          {workspace.smsAdmin && (
            <Link href={base + "/sms"}>
              <strong>تنظیمات پیامک</strong>
              <span>سرویس ارسال و کدهای احراز هویت</span>
            </Link>
          )}
        </div>
      )}
      {(workspace.hasFamilyLinks || workspace.role === "guardian") && (
        <div className="workspace-actions">
          <Link href={base + "/family"}>
            <strong>فرزندان من</strong>
            <span>سال تحصیلی، کلاس‌ها و درس‌های مجاز هر فرزند</span>
          </Link>
        </div>
      )}
      <FeatureDecisions items={workspace.features} />
      {!workspace.hasMobile && <PhoneFlow purpose="link" center={center} />}
    </section>
  );
}
