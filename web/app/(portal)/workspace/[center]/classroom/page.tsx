import { Shell } from "../../../../../features/classroom/Shell";
import { CourseList } from "../../../../../features/classroom/CourseList";
export default async function Page({
  params,
}: {
  params: Promise<{ center: string }>;
}) {
  const { center } = await params;
  return (
    <Shell
      center={center}
      title="میزکار درس‌ها"
      description="جلسات، تکالیف، تحویل‌ها و دفتر نمرهٔ هر درس در یک مسیر"
    >
      <CourseList center={center} />
    </Shell>
  );
}
