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
  if (!w?.grants.some((g) => g.startsWith("attendance.")))
    return <p>اختیار مشاهدهٔ دفتر جلسات را ندارید.</p>;
  return (
    <section>
      <PageHeader
        title="اجرای جلسات و حضور و غیاب"
        description="دفتر جلسات قطعی، ثبت وضعیت هنرجویان و نهایی‌سازی با سابقهٔ اصلاح"
      />
      <SessionList center={center} />
    </section>
  );
}
