"use client";
import { useEffect, useState } from "react";
import { ActivityForm } from "./ActivityForm";
import { read, root, type Course } from "./types";
export function NewActivity({
  center,
  course,
  session,
}: {
  center: string;
  course: string;
  session: string;
}) {
  const [c, C] = useState<Course | null>(null),
    [error, E] = useState("");
  useEffect(() => {
    const abort = new AbortController();
    read<Course>(root(center) + "/courses/" + course, abort.signal)
      .then(C)
      .catch((e) => {
        if (!abort.signal.aborted) E(e.message);
      });
    return () => abort.abort();
  }, [center, course]);
  return (
    <div className="learning-page">
      {error && (
        <p role="alert" className="learning-error">
          {error}
        </p>
      )}
      {c ? (
        c.active && (c.canAssign || c.canGrade) ? (
          <section className="learning-card">
            <h2>
              {c.title} · {c.classTitle}
            </h2>
            <p>
              زمان‌ها بر اساس منطقهٔ زمانی مرکز هستند. پیش‌نویس تا انتشار برای
              هنرجو نمایش داده نمی‌شود.
            </p>
            <ActivityForm center={center} course={c} session={session} />
          </section>
        ) : (
          <p>اختیار تعریف فعالیت برای این درس فعال نیست.</p>
        )
      ) : (
        !error && <p>در حال دریافت درس…</p>
      )}
    </div>
  );
}
