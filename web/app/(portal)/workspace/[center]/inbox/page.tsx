import { currentWorkspace } from "../../../../../features/identity/server";
import { PageHeader } from "../../../../../features/workspace/PageHeader";
import { DeliveryList } from "../../../../../features/notifications/DeliveryList";
export default async function Page({
  params,
}: {
  params: Promise<{ center: string }>;
}) {
  const { center } = await params;
  const w = await currentWorkspace(center);
  if (!w) return <p>ابتدا وارد مرکز شوید.</p>;
  return (
    <section>
      <PageHeader
        title="اعلان‌های من"
        description="پیام‌های آموزشی و اطلاع‌رسانی مربوط به شما در این مرکز"
      />
      <DeliveryList center={center} />
    </section>
  );
}
