import { currentWorkspace } from "../../../../../features/identity/server";
import { SmsSettings } from "../../../../../features/identity/SmsSettings";
import { NotificationCenter } from "../../../../../features/notifications/Center";
import { PageHeader } from "../../../../../features/workspace/PageHeader";

export default async function SmsPage({
  params,
}: {
  params: Promise<{ center: string }>;
}) {
  const { center } = await params;
  const workspace = await currentWorkspace(center);
  const manageEvents = workspace?.grants.includes("notifications.manage");
  if (!manageEvents && !workspace?.smsAdmin)
    return <p>اختیار مدیریت پیام‌های این مرکز را ندارید.</p>;
  return (
    <section>
      <PageHeader title="مدیریت پیام" />
      {manageEvents ? (
        <NotificationCenter center={center} smsAdmin={!!workspace?.smsAdmin} />
      ) : (
        <SmsSettings />
      )}
    </section>
  );
}
