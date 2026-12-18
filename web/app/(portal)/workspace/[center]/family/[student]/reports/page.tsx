import { PageHeader } from "../../../../../../../features/workspace/PageHeader";
import { ReportScreen } from "../../../../../../../features/reports/ReportScreen";
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ center: string; student: string }>;
  searchParams: Promise<{ section?: string; status?: string }>;
}) {
  const { center, student } = await params;
  const query = await searchParams;
  const section = query.section === "learning" ? "learning" : "attendance";
  const status = (section === "learning" ? ["overdue", "scored"] : ["absent"]).includes(query.status || "") ? query.status || "" : "";
  return (
    <section>
      <PageHeader
        title="گزارش آموزشی فرزند"
        description="حضور و نتایج در محدودهٔ ارتباط و اختیارهای فعال شما"
        back={{
          href: `/workspace/${encodeURIComponent(center)}/family/${encodeURIComponent(student)}`,
          label: "پروندهٔ فرزند",
        }}
      />
      <ReportScreen key={center + student + section + status} center={center} child={student} initialSection={section} initialFilters={{ status }} />
    </section>
  );
}
