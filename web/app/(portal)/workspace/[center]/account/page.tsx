import { PageHeader } from "../../../../../features/workspace/PageHeader";
import { Profile } from "../../../../../features/identity/Profile";
import { currentWorkspace } from "../../../../../features/identity/server";

export default async function AccountPage({ params }: { params: Promise<{ center: string }> }) {
  const { center } = await params;
  const workspace = await currentWorkspace(center);
  if (!workspace) return <p>برای مشاهدهٔ پروفایل، وارد مرکز شوید.</p>;
  return (
    <section className="stack">
      <PageHeader title="پروفایل من" description={workspace.center.title} />
      <Profile center={center} fallbackName={workspace.name} fallbackRole={workspace.roleTitle} />
    </section>
  );
}
