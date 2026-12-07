import { Shell } from "../../../../../../../../features/classroom/Shell";
import { NewActivity } from "../../../../../../../../features/classroom/NewActivity";
import { base } from "../../../../../../../../features/classroom/types";
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ center: string; course: string }>;
  searchParams: Promise<{ session?: string }>;
}) {
  const { center, course } = await params,
    q = await searchParams;
  return (
    <Shell
      center={center}
      title="تعریف فعالیت آموزشی"
      description="تکلیف با تحویل هنرجو یا ارزیابی کلاسی و عملی"
      back={{ href: base(center) + "/" + course, label: "میزکار درس" }}
    >
      <NewActivity center={center} course={course} session={q.session || ""} />
    </Shell>
  );
}
