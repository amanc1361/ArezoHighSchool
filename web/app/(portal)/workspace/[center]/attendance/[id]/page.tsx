import Link from "next/link";
import { currentWorkspace } from "../../../../../../features/identity/server";
import { PageHeader } from "../../../../../../features/workspace/PageHeader";
import { Register } from "../../../../../../features/attendance/Register";
import "../attendance.css";
export default async function RegisterPage({
  params,
}: {
  params: Promise<{ center: string; id: string }>;
}) {
  const { center, id } = await params,
    w = await currentWorkspace(center);
  if (!w?.grants.some((g) => g.startsWith("attendance.")))
    return <p>اختیار مشاهدهٔ دفتر جلسات را ندارید.</p>;
  return (
    <section>
      <PageHeader
        title="دفتر جلسه"
        description="حضور و غیاب بر اساس فهرست قطعی همین جلسه"
        back={{
          href: `/workspace/${encodeURIComponent(center)}/attendance`,
          label: "فهرست جلسات",
        }}
      />
      {w.grants.some(
        (g) => g === "calendar.changes.view" || g === "calendar.changes.manage",
      ) && (
        <Link
          className="workspace-back"
          href={`/workspace/${encodeURIComponent(center)}/calendar/changes/${encodeURIComponent(id)}`}
        >
          اصلاح زمان یا برنامه‌ریزی جبرانی این جلسه ←
        </Link>
      )}
      <Register center={center} id={id} />
    </section>
  );
}
