import { currentWorkspace } from "../../../../../features/identity/server";
import { OnlineClass } from "../../../../../features/online-class/OnlineClass";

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
  const canManage = workspace?.role === "admin" && workspace.grants.includes("onlineclass.manage");
  if (!workspace || (!workspace.onlineClass && !canManage))
    return <p>چنین بخشی وجود ندارد.</p>;
  return <OnlineClass key={center} center={center} mock={mock === "1" && canManage} />;
}
