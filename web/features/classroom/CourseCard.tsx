import Link from "next/link";
import { useId } from "react";
import { NavIcon } from "../workspace/NavIcon";
import { base, type Course } from "./types";
export function CourseCard({
  center,
  course,
}: {
  center: string;
  course: Course;
}) {
  const titleId = useId(),
    classId = useId();
  return (
    <article className="course-card" aria-labelledby={titleId}>
      <div className="course-card-top">
        <span className="course-card-icon" aria-hidden>
          <NavIcon name="education" />
        </span>
        <div className="course-card-year">
          <span>سال تحصیلی</span>
          <strong>{course.yearTitle}</strong>
        </div>
        {!course.active && (
          <span className="course-card-inactive">غیرفعال</span>
        )}
      </div>
      <h2 id={titleId}>{course.title}</h2>
      <dl className="course-card-details">
        <div>
          <dt>کلاس</dt>
          <dd id={classId}>{course.classTitle}</dd>
        </div>
      </dl>
      <div className="course-card-bottom">
        <div className="course-card-kind">
          <span className="course-card-badge">
            {course.modules.length ? "پودمانی" : "سالی‌واحدی"}
          </span>
          {course.modules.length > 0 && (
            <small>{course.modules.length.toLocaleString("fa")} پودمان</small>
          )}
        </div>
        <Link
          href={base(center) + "/" + course.id}
          className="course-card-open"
          aria-describedby={titleId + " " + classId}
        >
          <span>ورود به میزکار درس</span>
          <span aria-hidden>←</span>
        </Link>
      </div>
    </article>
  );
}
