import { PageHeader } from "../../../../../features/workspace/PageHeader";
import Link from "next/link";
import {
  currentWorkspace,
  membershipDirectory,
} from "../../../../../features/identity/server";
import { RoleForm } from "../../../../../features/identity/RoleForm";
export default async function Roles({
  params,
}: {
  params: Promise<{ center: string }>;
}) {
  const { center } = await params;
  const [w, d] = await Promise.all([
    currentWorkspace(center),
    membershipDirectory(center),
  ]);
  return (
    <section className="stack">
      <PageHeader
        title="تعریف نقش جدید"
        back={{
          href: "/workspace/" + center + "/members",
          label: "کاربران و دسترسی‌ها",
        }}
      />
      {w?.grants.includes("roles.manage") && d ? (
        <RoleForm center={center} permissions={d.permissions} />
      ) : (
        <p>دسترسی تعریف نقش ندارید.</p>
      )}
    </section>
  );
}
