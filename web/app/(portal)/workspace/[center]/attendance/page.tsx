import Link from "next/link";
import { currentWorkspace } from "../../../../../features/identity/server";
import { PageHeader } from "../../../../../features/workspace/PageHeader";
import { SessionList } from "../../../../../features/attendance/SessionList";
import "./attendance.css";
export default async function AttendancePage({
  params,
}: {
  params: Promise<{ center: string }>;
}) {
  const { center } = await params,
    w = await currentWorkspace(center);
  if (w?.grants.includes("attendance.daily") && !w.grants.some((g)=>["attendance.view","attendance.manage","attendance.reopen","attendance.record"].includes(g))) return <Link href={`/workspace/${encodeURIComponent(center)}/attendance/daily`}>مشاهدهٔ حضور روزانهٔ مدرسه</Link>;
  if (!w?.grants.some((g) => ["attendance.view","attendance.manage","attendance.reopen","attendance.record"].includes(g)))
    return <p>اختیار مشاهدهٔ دفتر جلسات را ندارید.</p>;
  return (
    <section className="attendance-list-page">
      <PageHeader
        title="ثبت حضور"
        description="جلسهٔ امروز را انتخاب کنید و حضور هنرجویان را ثبت کنید"
      />
      <SessionList center={center} />
    </section>
  );
}
