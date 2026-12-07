import { Shell } from "../../../../../../../../features/classroom/Shell";
import { ActivityScreen } from "../../../../../../../../features/classroom/ActivityScreen";
import { base } from "../../../../../../../../features/classroom/types";
export default async function Page({
  params,
}: {
  params: Promise<{ center: string; course: string; id: string }>;
}) {
  const { center, course, id } = await params;
  return (
    <Shell
      center={center}
      title="فعالیت آموزشی"
      description="محتوا، تحویل و ارزیابی فعالیت با حفظ سوابق"
      back={{ href: base(center) + "/" + course, label: "میزکار درس" }}
    >
      <ActivityScreen center={center} course={course} id={id} />
    </Shell>
  );
}
