import directoryStyles from "../../../../../../../features/weekly/plan-directory.module.css";
import plannerStyles from "../../../../../../../features/weekly/editor-layout.module.css";
import Link from "next/link";
import { currentWorkspace } from "../../../../../../../features/identity/server";
import { PageHeader } from "../../../../../../../features/workspace/PageHeader";
import { WeeklyEditor } from "../../../../../../../features/weekly/Editor";
import { weeklyData } from "../../../../../../../features/weekly/server";
import type { Choice, Page } from "../../../../../../../features/weekly/types";
import "../weekly.css";
export default async function New({
  params,
  searchParams,
}: {
  params: Promise<{ center: string }>;
  searchParams: Promise<{ year?: string }>;
}) {
  const { center } = await params,
    q = await searchParams,
    w = await currentWorkspace(center);
  if (!w?.grants.includes("calendar.weekly.manage"))
    return <p>اختیار تعریف طرح هفتگی را ندارید.</p>;
  const year = q.year
    ? (
        await weeklyData<Page<Choice>>(
          center,
          "/years?yearId=" + encodeURIComponent(q.year),
        )
      )?.items[0]
    : null;
  if (!year?.active)
    return (
      <section
        className={`planning-page weekly-page ${plannerStyles.detailPage}`}
      >
        <PageHeader title="طرح هفتگی جدید" />
        <div className={directoryStyles.empty}>
          <h2>برای ساخت طرح، یک سال تحصیلی فعال انتخاب کنید</h2>
          <p>
            {year
              ? "سال انتخاب‌شده غیرفعال است؛ طرح‌های قبلی آن از فهرست قابل مشاهده‌اند."
              : "سال تحصیلی انتخاب نشده یا قابل دسترسی نیست. از فهرست طرح‌ها، سال موردنظر را انتخاب کنید."}
          </p>
          <Link
            href={
              "/workspace/" + encodeURIComponent(center) + "/calendar/weekly"
            }
          >
            بازگشت به فهرست و انتخاب سال
          </Link>
        </div>
      </section>
    );
  return (
    <section
      className={`planning-page weekly-page ${plannerStyles.detailPage}`}
    >
      <Link
        className="weekly-back"
        href={"/workspace/" + center + "/calendar/weekly?year=" + year.id}
      >
        ← فهرست طرح‌های هفتگی
      </Link>
      <PageHeader
        title="طرح هفتگی جدید"
        description="ساعت‌بندی و کلاس‌ها را انتخاب کنید؛ سپس روی خانه‌های جدول درس و دبیر قرار دهید."
      />
      <WeeklyEditor center={center} year={year} canEdit />
    </section>
  );
}
