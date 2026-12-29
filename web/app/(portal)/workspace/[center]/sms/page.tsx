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
  const canApprove = workspace.grants.includes("notifications.approve");
  const manager = manageEvents || workspace.smsAdmin || canApprove;
  return (
    <section className="area-c-sms">
      <PageHeader title={manager ? "مدیریت پیام" : "پیام‌ها"} description={manager ? undefined : "اعلان‌ها و پیام‌های سامانه"} />
      {manager ? (
        <NotificationCenter
          key={center}
          center={center}
          manageEvents={manageEvents}
          canApprove={canApprove}
          smsAdmin={workspace.smsAdmin}
        />
      ) : (
        <DeliveryList center={center} />
      )}
    </section>
  );
}
