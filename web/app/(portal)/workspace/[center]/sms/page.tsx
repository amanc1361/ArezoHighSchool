import { PageHeader } from "../../../../../features/workspace/PageHeader";
import { SmsSettings } from "../../../../../features/identity/SmsSettings";
export default async function SmsPage({
  params,
}: {
  params: Promise<{ center: string }>;
}) {
  const { center } = await params;
  return (
    <section className="stack">
      <PageHeader
        title="تنظیمات پیامک"
        description="سرویس ارسال کدهای احراز هویت"
        back={{ href: "/workspace/" + center, label: "پیشخوان" }}
      />
      <SmsSettings />
    </section>
  );
}
