import { currentWorkspace } from "../../../../../features/identity/server";
import { OnlineClass } from "../../../../../features/online-class/OnlineClass";
import { canManageOnlineClass, canSeeOnlineClass } from "../../../../../features/workspace/access";

export default async function OnlineClassPage({
  params,
  searchParams,
}: {
  params: Promise<{ center: string }>;
  searchParams: Promise<{ mock?: string }>;
}) {
  const { center } = await params;
  const { mock } = await searchParams;
  const workspace = await currentWorkspace(center);
  const canManage = !!workspace && canManageOnlineClass(workspace);
  // Same rule as the menu (canSeeOnlineClass): hidden until the main admin
  // enables it; settings stay main-admin only; backend requires the join grant.
  if (!workspace || !canSeeOnlineClass(workspace))
    return <p>چنین بخشی وجود ندارد.</p>;
  return <OnlineClass key={center} center={center} mock={mock === "1" && canManage} />;
}
