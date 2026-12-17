import { Shell } from "../../../../../../features/classroom/Shell";
import { Workbench } from "../../../../../../features/classroom/Workbench";
import { base } from "../../../../../../features/classroom/types";
export default async function Page({
  params,
}: {
  params: Promise<{ center: string; course: string }>;
}) {
  const { center, course } = await params;
  return (
    <Shell
      compact
      center={center}
      title="میزکار درس"
      description="فعالیت‌های آموزشی و جلسات همین ارائهٔ درس"
      back={{ href: base(center), label: "فهرست درس‌ها" }}
    >
      <Workbench center={center} id={course} />
    </Shell>
  );
}
