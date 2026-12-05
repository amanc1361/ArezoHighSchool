import { PageHeader } from "../../../../../features/workspace/PageHeader";
import Link from "next/link";
import {
  groupPolicy,
  candidateDirectory,
} from "../../../../../features/identity/server";
import { GroupEditor } from "../../../../../features/identity/GroupEditor";
export default async function Groups({
  params,
}: {
  params: Promise<{ center: string }>;
}) {
  const { center } = await params;
  const [policy, directory] = await Promise.all([
    groupPolicy(center),
    candidateDirectory(center),
  ]);
  return (
    <section className="stack">
      <PageHeader
        title="گروه‌ها و دسترسی داوطلبان"
        back={{
          href: "/workspace/" + encodeURIComponent(center),
          label: "پیشخوان",
        }}
      />
      {policy && directory ? (
        <GroupEditor
          key={center}
          initial={policy}
          directory={directory}
          center={center}
        />
      ) : (
        <p>دسترسی مدیریت گروه‌های این مرکز را ندارید.</p>
      )}
    </section>
  );
}
