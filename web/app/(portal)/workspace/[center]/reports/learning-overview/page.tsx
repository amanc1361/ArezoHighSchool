import { PageHeader } from "../../../../../../features/workspace/PageHeader";
import { currentWorkspace } from "../../../../../../features/identity/server";
import { OverviewScreen } from "../../../../../../features/reports/OverviewScreen";
import { ReportNavigation } from "../../../../../../features/reports/ReportNavigation";
import type { OverviewQuery } from "../../../../../../features/reports/types";
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ center: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { center } = await params,
    q = await searchParams,
    w = await currentWorkspace(center);
  if (!w?.grants.some((g) => ["reports.view", "reports.assigned"].includes(g)))
    return <p>اختیار مشاهدهٔ نمای تکالیف و نتایج را ندارید.</p>;
  const value = (key: string) =>
    typeof q[key] === "string" ? (q[key] as string) : "";
  const initial: Partial<OverviewQuery> = {};
  for (const key of [
    "startsOn",
    "endsOn",
    "yearId",
    "classId",
    "offeringId",
    "q",
    "focus",
    "order",
  ] as const)
    if (value(key)) initial[key] = value(key);
  initial.page = /^\d+$/.test(value("page"))
    ? Math.min(100000, Math.max(1, Number(value("page"))))
    : 1;
  initial.module = /^\d+$/.test(value("module")) ? Number(value("module")) : 0;
  return (
    <section className="report-page">
      <PageHeader
        title="نمای تکالیف و نتایج"
        description="پیگیری تحویل‌ها و نتایج منتشرشده در درس‌های مجاز شما"
      />
      <ReportNavigation center={center} active="learning" />
      <OverviewScreen
        key={center + JSON.stringify(initial)}
        center={center}
        mode="learning"
        initialQuery={initial}
      />
    </section>
  );
}
