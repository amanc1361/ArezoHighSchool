import { currentWorkspace } from "../../../../../features/identity/server";
import { ReportNavigation } from "../../../../../features/reports/ReportNavigation";
import { PageHeader } from "../../../../../features/workspace/PageHeader";
import { ReportScreen } from "../../../../../features/reports/ReportScreen";
export default async function Page({
  params,
}: {
  params: Promise<{ center: string }>;
}) {
  const { center } = await params;
  const w = await currentWorkspace(center);
  return (
    <section className="report-page">
      <PageHeader
        title="گزارش آموزشی"
        description="حضور در جلسات، وضعیت تکالیف و نتایج منتشرشدهٔ هر هنرجو"
      />
      {w?.grants.some((g) =>
        ["reports.view", "reports.assigned"].includes(g),
      ) && <ReportNavigation center={center} active="individual" />}
      <ReportScreen key={center} center={center} />
    </section>
  );
}
