import { currentWorkspace } from "../../../../../features/identity/server";
import { Tasks } from "../../../../../features/tasks/Tasks";

export default async function TasksPage({
  params,
}: {
  params: Promise<{ center: string }>;
}) {
  const { center } = await params;
  const workspace = await currentWorkspace(center);
  if (
    !workspace?.grants.some(
      (code) => code === "tasks.manage" || code === "tasks.mine",
    )
  )
    return <p>به کارهای این مرکز دسترسی ندارید.</p>;
  return <Tasks key={center} center={center} />;
}
