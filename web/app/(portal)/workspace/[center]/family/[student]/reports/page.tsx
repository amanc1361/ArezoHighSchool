import { PageHeader } from "../../../../../../../features/workspace/PageHeader";
import { ReportScreen } from "../../../../../../../features/reports/ReportScreen";
export default async function Page({
  params,
}: {
  params: Promise<{ center: string; student: string }>;
}) {
  const { center, student } = await params;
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
      <ReportScreen key={center} center={center} child={student} />
    </section>
  );
}
