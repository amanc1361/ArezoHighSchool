import { currentWorkspace } from "../../../../../features/identity/server";
import { DeliveryList } from "../../../../../features/notifications/DeliveryList";
import { NotificationCenter } from "../../../../../features/notifications/Center";
import { PageHeader } from "../../../../../features/workspace/PageHeader";

export default async function SmsPage({
  params,
}: {
  params: Promise<{ center: string }>;
}) {
  const { center } = await params;
  const workspace = await currentWorkspace(center);
  if (!workspace) return <p>ابتدا وارد مرکز شوید.</p>;
  const manageEvents = workspace.grants.includes("notifications.manage");
  const manager = manageEvents || workspace.smsAdmin;
  return (
    <section>
      <PageHeader title={manager ? "مدیریت پیام" : "پیام‌های من"} />
      {manager ? (
        <NotificationCenter
          key={center}
          center={center}
          manageEvents={manageEvents}
          smsAdmin={workspace.smsAdmin}
        />
      ) : (
        <DeliveryList center={center} />
      )}
    </section>
  );
}
