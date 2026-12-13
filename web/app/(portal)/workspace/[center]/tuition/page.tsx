import { currentWorkspace } from "../../../../../features/identity/server";
import { Tuition } from "../../../../../features/tuition/Tuition";

export default async function TuitionPage({
  params,
}: {
  params: Promise<{ center: string }>;
}) {
  const { center } = await params;
  const workspace = await currentWorkspace(center);
  if (
    !workspace?.grants.some(
      (code) => code === "finance.view" || code === "tuition.mine",
    )
  )
    return <p>به اطلاعات مالی این مرکز دسترسی ندارید.</p>;
  return <Tuition grants={workspace.grants} key={center} center={center} />;
}
