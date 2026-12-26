import { RecordRow, RecordStatus, RecordOpen } from "../workspace/RecordRow";
import { base, type Course } from "./types";
export function CourseCard({ center, course }: { center: string; course: Course }) {
  const href = base(center) + "/" + course.id;
  return <RecordRow title={course.title} href={href}
    details={center === "academy" ? [{ label: "دوره", value: course.title }] : [{ label: "کلاس", value: course.classTitle }, { label: "سال تحصیلی", value: course.yearTitle }]}
    status={<><RecordStatus tone={course.active ? "info" : "neutral"}>{!course.active ? "غیرفعال" : center === "academy" ? "دورهٔ فعال" : course.modules.length ? "پودمانی" : "سالی‌واحدی"}</RecordStatus>{course.modules.length > 0 && <small>{course.modules.length.toLocaleString("fa")} پودمان</small>}</>}
    extra={course.active && course.staff && <nav className="course-quick-actions" aria-label={"عملیات " + course.title}>
      <RecordOpen href={href + "?tab=register&registerMode=attendance"}>دفتر حضور</RecordOpen>
      {course.canGrade && <RecordOpen href={href + "?tab=register&registerMode=grades"}>دفتر نمره</RecordOpen>}
      {course.canAssign && <RecordOpen href={href + "/activities/new"}>تعریف تکلیف</RecordOpen>}
    </nav>}
    actions={<RecordOpen href={href} label={"ورود به " + (center === "academy" ? "دوره " : "درس ") + course.title}>{center === "academy" ? "ورود به دوره" : "ورود به درس"}</RecordOpen>}
  />;
}
