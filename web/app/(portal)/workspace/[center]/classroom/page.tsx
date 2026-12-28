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
      title={center === "academy" ? "دوره‌های من" : "درس‌های من"}
      description={center === "academy" ? "دوره‌ها، تمرین‌ها و تحویل‌های شما" : "تکلیف‌ها، جلسه‌ها و نمره‌های هر درس"}
    >
      <CourseList center={center} />
    </Shell>
  );
}
