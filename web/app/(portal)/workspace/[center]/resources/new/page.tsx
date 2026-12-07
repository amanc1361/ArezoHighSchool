import { currentWorkspace } from "../../../../../../features/identity/server";
import { PageHeader } from "../../../../../../features/workspace/PageHeader";
import { SpaceEditor } from "../../../../../../features/planning/SpaceEditor";
import "../planning.css";
export default async function NewSpace({
  params,
}: {
  params: Promise<{ center: string }>;
}) {
  const { center } = await params,
    w = await currentWorkspace(center);
  if (!w?.grants.includes("education.manage"))
    return <p>اختیار تعریف فضا ندارید.</p>;
  return (
    <section className="planning-page">
      <PageHeader
        title="تعریف فضای آموزشی"
        description="مشخصات، ظرفیت و تجهیزات موجود"
        back={{
          href: "/workspace/" + center + "/resources",
          label: "فضا و تجهیزات",
        }}
      />
      <SpaceEditor center={center} canEdit />
    </section>
  );
}
