import { currentWorkspace } from "../../../../../../../features/identity/server";
import { PageHeader } from "../../../../../../../features/workspace/PageHeader";
import { Editor } from "../../../../../../../features/session-changes/Editor";
import "../changes.css";
export default async function ChangePage({
  params,
}: {
  params: Promise<{ center: string; id: string }>;
}) {
  const { center, id } = await params,
    w = await currentWorkspace(center);
  if (
    !w?.grants.some(
      (g) => g === "calendar.changes.view" || g === "calendar.changes.manage",
    )
  )
    return <p>اختیار مشاهدهٔ تغییرات جلسه را ندارید.</p>;
  return (
    <section className="planning-page">
      <PageHeader
        title="اصلاح تک‌جلسه و جبرانی"
        description="تغییر برنامه با حفظ سابقهٔ جلسهٔ اصلی و بررسی دوبارهٔ رزرو منابع"
      />
      <Editor center={center} id={id} />
    </section>
  );
}
