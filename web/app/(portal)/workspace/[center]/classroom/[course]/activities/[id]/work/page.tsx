import { Shell } from "../../../../../../../../../features/classroom/Shell";
import { WorkScreen } from "../../../../../../../../../features/classroom/WorkScreen";
import { base } from "../../../../../../../../../features/classroom/types";
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ center: string; course: string; id: string }>;
  searchParams: Promise<{ account?: string }>;
}) {
  const { center, course, id } = await params,
    q = await searchParams;
  return (
    <Shell
      center={center}
      title="تحویل و بازخورد"
      description="نسخه‌های تحویل، ارزیابی و نتیجهٔ منتشرشده"
      back={{
        href: base(center) + "/" + course + "/activities/" + id,
        label: "فعالیت آموزشی",
      }}
    >
      <WorkScreen
        course={course}
        center={center}
        id={id}
        account={q.account || ""}
      />
    </Shell>
  );
}
