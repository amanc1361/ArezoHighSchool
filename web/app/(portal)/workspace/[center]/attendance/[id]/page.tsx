import Link from "next/link";
import { currentWorkspace } from "../../../../../../features/identity/server";
import { PageHeader } from "../../../../../../features/workspace/PageHeader";
import { Register } from "../../../../../../features/attendance/Register";
import "../attendance.css";
export default async function RegisterPage({
  params,
  searchParams,
}: {
  params: Promise<{ center: string; id: string }>;
  searchParams: Promise<{from?:string;date?:string;class?:string;status?:string;q?:string;page?:string}>;
}) {
  const { center, id } = await params,
    w = await currentWorkspace(center),
    query = await searchParams;
  if (!w?.grants.some((g) => ["attendance.view","attendance.manage","attendance.reopen","attendance.record"].includes(g)))
    return <p>اختیار مشاهدهٔ دفتر جلسات را ندارید.</p>;
  const fromDaily = query.from === "daily" && w.grants.includes("attendance.daily");
  const backQuery = new URLSearchParams();
  for (const key of ["date","class","status","q","page"] as const) {
    const value = query[key];
    if (value) backQuery.set(key, value);
  }
  return (
    <section>
      <PageHeader
        title="دفتر جلسه"
        description="حضور و غیاب بر اساس فهرست قطعی همین جلسه"
        back={{
          href: `/workspace/${encodeURIComponent(center)}/attendance` + (fromDaily ? "/daily?" + backQuery.toString() : ""),
          label: fromDaily ? "حضور روزانهٔ مدرسه" : "فهرست جلسات",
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
