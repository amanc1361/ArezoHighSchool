import { currentWorkspace } from "../../../../../../features/identity/server";
import { PageHeader } from "../../../../../../features/workspace/PageHeader";
import { educationData } from "../../../../../../features/education/server";
import { OfferingEditor } from "../../../../../../features/planning/OfferingEditor";
import type { Year } from "../../../../../../features/education/types";
import type { Page, Offering } from "../../../../../../features/planning/types";
import "../../resources/planning.css";
export default async function OfferingPage({
  params,
}: {
  params: Promise<{ center: string; id: string }>;
}) {
  const { center, id } = await params,
    w = await currentWorkspace(center);
  if (
    !w ||
    !w.grants.some((g) => g === "education.view" || g === "education.manage")
  )
    return <p>اختیار مشاهدهٔ ارائه ندارید.</p>;
  const data = await educationData<Offering>(
      center,
      "/offerings/" + encodeURIComponent(id),
    ),
    years = data
      ? await educationData<Page<Year>>(center, "/years?id=" + data.yearId)
      : null,
    year = years?.items[0];
  return (
    <section className="planning-page">
      <PageHeader
        title={data?.title || "ارائهٔ درس"}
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
      {data && year ? (
        <OfferingEditor
          key={id}
          center={center}
          year={year}
          initial={data}
          canEdit={w.grants.includes("education.manage")}
        />
      ) : (
        <p>ارائه در این مرکز پیدا نشد.</p>
      )}
    </section>
  );
}
