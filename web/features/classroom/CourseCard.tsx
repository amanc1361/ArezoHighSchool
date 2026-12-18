import { RecordRow, RecordStatus, RecordOpen } from "../workspace/RecordRow";
import { base, type Course } from "./types";
export function CourseCard({ center, course }: { center: string; course: Course }) {
  const href = base(center) + "/" + course.id;
  return <RecordRow title={course.title} href={href}
    details={[{ label: "کلاس", value: course.classTitle }, { label: "سال تحصیلی", value: course.yearTitle }]}
    status={<><RecordStatus tone={course.active ? "info" : "neutral"}>{!course.active ? "غیرفعال" : course.modules.length ? "پودمانی" : "سالی‌واحدی"}</RecordStatus>{course.modules.length > 0 && <small>{course.modules.length.toLocaleString("fa")} پودمان</small>}</>}
    actions={<RecordOpen href={href} label={"ورود به درس " + course.title + "، کلاس " + course.classTitle}>ورود به درس</RecordOpen>}
  />;
}
