import { currentWorkspace } from "../../../../../../features/identity/server";
import { PageHeader } from "../../../../../../features/workspace/PageHeader";
import { educationData } from "../../../../../../features/education/server";
import { SpaceEditor } from "../../../../../../features/planning/SpaceEditor";
import type { Space } from "../../../../../../features/planning/types";
import "../planning.css";
export default async function SpacePage({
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
    return <p>اختیار مشاهدهٔ فضا ندارید.</p>;
  const data = await educationData<Space>(
    center,
    "/spaces/" + encodeURIComponent(id),
  );
  return (
    <section className="planning-page">
      <PageHeader
        title={data?.title || "فضای آموزشی"}
        back={{
          href: "/workspace/" + center + "/resources",
          label: "فضا و تجهیزات",
        }}
      />
      {data ? (
        <SpaceEditor
          key={id}
          center={center}
          initial={data}
          canEdit={w.grants.includes("education.manage")}
        />
      ) : (
        <p>فضا در این مرکز پیدا نشد.</p>
      )}
    </section>
  );
}
