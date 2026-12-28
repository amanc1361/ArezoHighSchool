import { PageHeader } from "../../../../../../../features/workspace/PageHeader";
import { currentWorkspace } from "../../../../../../../features/identity/server";
import { ReportScreen } from "../../../../../../../features/reports/ReportScreen";
import { safeDate } from "../../../../../../../features/reports/overview-filters";
import type { Filters } from "../../../../../../../features/reports/types";
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ center: string; student: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { center, student } = await params,
    q = await searchParams,
    w = await currentWorkspace(center);
  if (!w?.grants.some((g) => ["reports.view", "reports.assigned"].includes(g)))
    return <p>اختیار مشاهدهٔ گزارش فردی از این مسیر را ندارید.</p>;
  const value = (key: string) =>
    typeof q[key] === "string" ? (q[key] as string) : "";
  const learning = value("section") === "learning";
  const initial: Partial<Filters> = {
    status: value("status"),
    module:
      learning && /^\d+$/.test(value("module")) ? Number(value("module")) : 0,
    yearId: value("yearId"),
    classId: value("classId"),
    offeringId: value("offeringId"),
  };
  for (const key of ["startsOn", "endsOn"] as const) {
    const date = safeDate(value(key), "");
    if (date) initial[key] = date;
  }
  const backParams = value("return").slice(0, 3000),
    back =
      `/workspace/${encodeURIComponent(center)}/reports/${value("returnSection") === "learning" ? "learning-overview" : "overview"}` +
      (backParams ? "?" + new URLSearchParams(backParams) : "");
  return (
    <section className="report-page">
      <PageHeader
        title="گزارش فردی هنرجو"
        description="جزئیات با محدودهٔ انتخاب‌شده در نمای تجمیعی"
        back={{ href: back, label: "بازگشت به نمای تجمیعی" }}
      />
      <ReportScreen
        key={
          center +
          student +
          (learning ? "learning" : "attendance") +
          JSON.stringify(initial)
        }
        center={center}
        selectedStudent={student}
        initialFilters={initial}
        initialSection={learning ? "learning" : "attendance"}
      />
    </section>
  );
}
