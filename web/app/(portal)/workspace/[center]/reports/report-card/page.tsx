import { currentWorkspace } from "../../../../../../features/identity/server";
import { ReportCardPrint, type CardPeriod } from "../../../../../../features/reports/ReportCardPrint";
export default async function Page({ params, searchParams }: { params: Promise<{ center: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { center } = await params, q = await searchParams, workspace = await currentWorkspace(center);
  if (!workspace) return <p>برای مشاهدهٔ کارنامه ابتدا وارد مرکز شوید.</p>;
  const period = (["weekly", "monthly", "yearly"].includes(String(q.period)) ? q.period : "monthly") as CardPeriod;
  const student = typeof q.student === "string" ? q.student : "";
  if (!student) return <p>هنرجو مشخص نشده است؛ کارنامه را از صفحهٔ گزارش‌ها باز کنید.</p>;
  return <ReportCardPrint center={center} centerTitle={workspace.center.title} student={student} family={q.family === "1"} period={period} />;
}
