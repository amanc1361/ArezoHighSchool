import Link from "next/link";
import { base, type Course } from "./types";
export function CourseCard({ center, course }: { center: string; course: Course }) {
  const href = base(center) + "/" + course.id;
  return <li className="course-row">
    <span className="course-tile" aria-hidden="true">{course.title.charAt(0)}</span>
    <div className="course-row-info">
      <Link href={href} aria-label={"ورود به " + (center === "academy" ? "دوره " : "درس ") + course.title}><strong>{course.title}</strong></Link>
      <p>{course.classTitle} · {course.yearTitle}{course.modules.length ? " · " + course.modules.length.toLocaleString("fa") + " پودمان" : ""}</p>
      {course.active && course.staff && <nav className="course-quick-actions" aria-label={"عملیات " + course.title}>
        <Link href={href + "?tab=register&registerMode=attendance"}>دفتر حضور</Link>
        {course.canGrade && <Link href={href + "?tab=register&registerMode=grades"}>دفتر نمره</Link>}
        {course.canAssign && <Link href={href + "/activities/new"}>تعریف تکلیف</Link>}
      </nav>}
    </div>
    <span className={course.active ? "course-pill" : "course-pill course-pill-off"}>{!course.active ? "غیرفعال" : course.staff ? "دبیر" : "هنرجو"}</span>
    <span className="course-chevron" aria-hidden="true">‹</span>
  </li>;
}
