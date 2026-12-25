"use client";
import { NavIcon } from "./NavIcon";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { components } from "../identity/schema";
import { read, root, base, date, clock, type Course, type Activity, type Detail } from "../classroom/types";
import { readPages } from "./read-pages";
import styles from "./today.module.css";
type S = components["schemas"];
type Attention = { course: Course; activity: Activity; pending: number; unreleased: number };

export function Today({ center, attendance, classroom, management, agenda }: { management?: boolean; agenda?: boolean; center: string; attendance: boolean; classroom: boolean }) {
  const [sessions, setSessions] = useState<S["AttendanceSession"][] | null>(null);
  const [courses, setCourses] = useState<Course[]>([]);
  const [attention, setAttention] = useState<Attention[] | null>(null);
  const [sessionError, setSessionError] = useState("");
  const [workError, setWorkError] = useState("");
  const [attempt, retry] = useState(0);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    const abort = new AbortController();
    setCourses([]); setSessions(null); setAttention(null); setSessionError(""); setWorkError("");
    const api = `/api/centers/${encodeURIComponent(center)}`;
    if (attendance) void (async () => {
      try {
        const context = await read<S["AttendanceContext"]>(api + "/attendance/context", abort.signal);
        const rows = await readPages<S["AttendanceSession"]>(api + "/attendance?" + new URLSearchParams({ startsOn: context.today, endsOn: context.today }), abort.signal);
        if (!abort.signal.aborted) setSessions(rows.sort((a, b) => a.startMinute - b.startMinute));
      } catch (e) { if (!abort.signal.aborted) setSessionError(e instanceof Error ? e.message : "جلسات دریافت نشدند."); }
    })();
    if (classroom) void (async () => {
      try {
        const courses = await readPages<Course>(root(center), abort.signal);
        if (!abort.signal.aborted) setCourses(courses.filter((c) => c.active && c.staff));
        const items: Attention[] = [];
        for (const course of courses.filter((c) => c.active && c.staff && (c.canGrade || c.canRelease))) {
          const activities = await readPages<Activity>(root(center) + "/courses/" + course.id + "/activities", abort.signal);
          for (const activity of activities) {
            if (activity.state !== "published" || activity.opensAt.slice(0, 10) > course.today) continue;
            let pending = 0, unreleased = 0;
            for (let page = 1; ; page++) {
              const detail = await read<Detail>(root(center) + "/activities/" + activity.id + "?page=" + page, abort.signal);
              for (const learner of detail.learners.items) {
                const current = learner.review && learner.review.submissionVersion === learner.submissionVersion;
                if (course.canGrade && !current && (activity.kind === "assessment" || learner.submissionVersion > 0)) pending++;
                if (course.canRelease && current && !learner.review!.releasedAt) unreleased++;
              }
              if (page * detail.learners.pageSize >= detail.learners.total) break;
              if (!detail.learners.items.length) throw Error("دریافت تحویل‌ها کامل نشد.");
            }
            if (pending || unreleased) items.push({ course, activity, pending, unreleased });
          }
        }
        if (!abort.signal.aborted) setAttention(items.sort((a, b) => a.activity.dueAt.localeCompare(b.activity.dueAt)));
      } catch (e) { if (!abort.signal.aborted) setWorkError(e instanceof Error ? e.message : "کارهای آموزشی دریافت نشدند."); }
    })();
    return () => abort.abort();
  }, [center, attendance, classroom, attempt]);
  const rootHref = `/workspace/${encodeURIComponent(center)}`;
  const minute = (zone: string) => {
    const parts = new Intl.DateTimeFormat("en-GB", { timeZone: zone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now);
    return Number(parts.find((p) => p.type === "hour")?.value) * 60 + Number(parts.find((p) => p.type === "minute")?.value);
  };
  const next = sessions?.find((s) => s.state !== "cancelled" && s.endMinute > minute(s.timezone));
  return <section className={management ? "school-today" : styles.today} aria-label="امروز من">
    {attendance && <div className="school-sessions">
      <header><h2>{management && <NavIcon name="checked"/>}امروز من</h2>
      {management && <Link href={rootHref + (agenda ? "/calendar/agenda" : "/attendance")}>{agenda ? "برنامهٔ من" : "همهٔ جلسات"} ←</Link>}</header>
      {sessionError ? <p role="alert">{sessionError} <button type="button" onClick={() => retry((n) => n + 1)}>دریافت دوباره</button></p> : sessions === null ? <p role="status">در حال دریافت کلاس‌های امروز…</p> : <>
        {!sessions.length && <p>امروز جلسه‌ای در برنامهٔ شما نیست. {!management && <Link href={rootHref + "/attendance"}>دیدن روزهای دیگر</Link>}</p>}
        {!!sessions.length && !next && <p>جلسهٔ جاری یا بعدیِ برقرار برای امروز ندارید؛ دفتر جلسات قبلی در دسترس است.</p>}
        <ul className={styles.rows}>{sessions.map((s) => <li key={s.id} data-current={s.id === next?.id}>
          <div><strong>{s.title} · {s.classTitle}</strong><p>{clock(s.startMinute)} تا {clock(s.endMinute)} · {s.state === "cancelled" ? "لغوشده" : s.id === next?.id ? s.startMinute <= minute(s.timezone) ? "کلاس جاری" : "کلاس بعدی" : s.registerState === "finalized" ? "دفتر نهایی‌شده" : "دفتر باز"}</p>{s.state !== "cancelled" && <small>{s.marked.toLocaleString("fa")} از {s.students.toLocaleString("fa")} هنرجو تعیین وضعیت شده‌اند</small>}</div>
          {s.state !== "cancelled" && <Link className={s.id === next?.id ? "button" : ""} href={rootHref + "/attendance/" + s.id}>{s.canRecord ? "ثبت حضور" : "مشاهدهٔ دفتر"}</Link>}
        </li>)}</ul>
      </>}
    </div>}
    {classroom && <div className="school-review">
      {!attendance && <h2>امروز من</h2>}
      {courses.length > 0 && <details className={styles.courseActions}><summary>ثبت حضور، نمره و تکلیف به تفکیک درس</summary>
        <ul className={styles.rows}>{courses.map((course) => {
          const href = base(center) + "/" + course.id;
          return <li key={course.id}><strong>{course.title} · {course.classTitle}</strong><div>
            <Link href={href + "?tab=register&registerMode=attendance"}>دفتر حضور</Link>
            {course.canGrade && <Link href={href + "?tab=register&registerMode=grades"}>دفتر نمره</Link>}
            {course.canAssign && <Link href={href + "/activities/new"}>تعریف تکلیف</Link>}
          </div></li>;
        })}</ul>
      </details>}
      <header><h3>{management && <NavIcon name="exam"/>}نیازمند بررسی</h3>
        {management && attention && <b>{attention.length.toLocaleString("fa")}</b>}</header>
      {workError ? <p role="alert">{workError} <button type="button" onClick={() => retry((n) => n + 1)}>دریافت دوباره</button></p> : attention === null ? <p role="status">در حال دریافت تحویل‌ها و نمره‌ها…</p> : !attention.length ? <p>تحویل منتظر ارزیابی یا نمرهٔ آمادهٔ انتشار پیدا نشد.</p> : <ul className={styles.rows}>{attention.map(({ course, activity: a, pending, unreleased }) => <li key={a.id}>
        <div><strong>{a.title}</strong><p>{course.title} · {course.classTitle} · موعد {date(a.dueAt.slice(0, 10))}</p><small>{pending > 0 ? `${pending.toLocaleString("fa")} مورد منتظر ارزیابی` : ""}{pending > 0 && unreleased > 0 ? " · " : ""}{unreleased > 0 ? `${unreleased.toLocaleString("fa")} نتیجهٔ منتشرنشده` : ""}</small></div>
        <Link href={base(center) + "/" + course.id + "?tab=register&registerMode=grades&activity=" + a.id}>بازکردن دفتر نمره</Link>
      </li>)}</ul>}
    </div>}
  </section>;
}
