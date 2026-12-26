import { currentWorkspace } from "../../../../../features/identity/server";
import { PageHeader } from "../../../../../features/workspace/PageHeader";
import { AcademyCourses } from "../../../../../features/academy/AcademyCourses";

export default async function Page({ params }: { params: Promise<{ center: string }> }) {
  const { center } = await params;
  const workspace = await currentWorkspace(center);
  if (center !== "academy" || !workspace?.grants.includes("education.manage") || !workspace.grants.includes("enrollment.view") || !workspace.grants.includes("finance.view"))
    return <p>به دوره‌های ماهور دسترسی ندارید.</p>;
  return <section className="academy-page">
    <PageHeader title="دوره‌های ماهور" description="مربی، کارآموز، جلسات و شهریهٔ هر دوره در پروندهٔ مستقل آن" />
    <AcademyCourses grants={workspace.grants} />
  </section>;
}
