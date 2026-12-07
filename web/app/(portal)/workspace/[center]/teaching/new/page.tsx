import { currentWorkspace } from "../../../../../../features/identity/server";
import { PageHeader } from "../../../../../../features/workspace/PageHeader";
import { educationData } from "../../../../../../features/education/server";
import { OfferingEditor } from "../../../../../../features/planning/OfferingEditor";
import type { Year } from "../../../../../../features/education/types";
import type { Page } from "../../../../../../features/planning/types";
import "../../resources/planning.css";
export default async function NewOffering({
  params,
  searchParams,
}: {
  params: Promise<{ center: string }>;
  searchParams: Promise<{ year?: string }>;
}) {
  const { center } = await params,
    q = await searchParams,
    w = await currentWorkspace(center);
  if (!w?.grants.includes("education.manage"))
    return <p>اختیار تعریف ارائه ندارید.</p>;
  const years = q.year
      ? await educationData<Page<Year>>(
          center,
          "/years?id=" + encodeURIComponent(q.year),
        )
      : null,
    year = years?.items[0];
  return (
    <section className="planning-page">
      <PageHeader
        title="تعریف ارائهٔ درس"
        description={year?.title}
        back={{
          href:
            "/workspace/" +
            center +
            "/teaching?tab=offerings&year=" +
            (year?.id || ""),
          label: "ارائه‌های درس",
        }}
      />
      {year && year.active ? (
        <OfferingEditor center={center} year={year} canEdit />
      ) : (
        <p>سال تحصیلی معتبر و فعال را از فهرست انتخاب کنید.</p>
      )}
    </section>
  );
}
