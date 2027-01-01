"use client";
import { SkeletonRows } from "./Skeleton";
import { NavIcon } from "./NavIcon";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { components } from "../identity/schema";
import { read, root, base, date, clock, type Course, type Activity, type Detail } from "../classroom/types";
import { readPages } from "./read-pages";
import styles from "./today.module.css";
type S = components["schemas"];
type Attention = { course: Course; activity: Activity; pending: number; unreleased: number };

export function Today({ center, attendance, classroom, management, agenda, onlineClass }: { management?: boolean; agenda?: boolean; onlineClass?: boolean; center: string; attendance: boolean; classroom: boolean }) {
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
  const pendingTotal = attention?.reduce((sum, item) => sum + item.pending, 0) ?? 0;
  const unreleasedTotal = attention?.reduce((sum, item) => sum + item.unreleased, 0) ?? 0;
  return <section className={(management ? "school-today " : "") + styles.today + " today-panel"} aria-label="امروز من">
    {attendance && next && <div className={styles.hero}>
      <span className={styles.tag}><i />{next.startMinute <= minute(next.timezone) ? "جلسهٔ جاری" : "جلسهٔ بعدی"} · {clock(next.startMinute)} تا {clock(next.endMinute)}</span>
      <h2>{next.title}</h2>
      <p>{next.classTitle} · {next.marked.toLocaleString("fa")} از {next.students.toLocaleString("fa")} {center === "academy" ? "کارآموز" : "هنرجو"} تعیین وضعیت شده‌اند</p>
      <div className={styles.heroRow}>
        <div className={styles.heroMeta}>{next.registerState === "finalized" ? "دفتر نهایی شده است" : "دفتر حضور باز است"}<span>{next.canRecord ? "ثبت حضور چند دقیقه طول می‌کشد" : "فقط مشاهدهٔ دفتر"}</span></div>
        {onlineClass && <Link className={styles.heroButton} href={rootHref + "/online-class"}>ورود به کلاس آنلاین</Link>}
        <Link className={styles.heroButton} href={rootHref + "/attendance/" + next.id}>{next.canRecord ? "ثبت حضور" : "مشاهدهٔ دفتر"}</Link>
      </div>
    </div>}
    {attendance && sessions !== null && !next && <div className={styles.hero}>
      <span className={styles.tag}><i />امروز</span>
      <h2>{pendingTotal ? "تحویل‌هایی منتظر بررسی شماست" : "روز آرامی در پیش دارید"}</h2>
      <p>{pendingTotal ? `${pendingTotal.toLocaleString("fa")} تحویل منتظر ارزیابی و ${unreleasedTotal.toLocaleString("fa")} نمرهٔ آمادهٔ انتشار دارید.` : "جلسهٔ جاری یا بعدی و کار فوری ندارید."}</p>
      <div className={styles.heroRow}>
        <div className={styles.heroMeta}>{sessions.length ? "جلسه‌های امروز تمام شده‌اند" : "امروز جلسه‌ای ندارید"}<span>برنامهٔ روزهای دیگر را ببینید</span></div>
        <Link className={styles.heroButton} href={rootHref + (agenda ? "/calendar/agenda" : "/attendance")}>برنامهٔ من</Link>
      </div>
    </div>}
    <div className={styles.stats}>
      <div className={styles.stat}><b>{sessions ? sessions.filter((s) => s.state !== "cancelled").length.toLocaleString("fa") : "…"}</b><span>جلسهٔ امروز</span></div>
      <div className={styles.stat + (pendingTotal ? " " + styles.statHot : "")}><b>{attention ? pendingTotal.toLocaleString("fa") : "…"}</b><span>تحویل منتظر</span></div>
      <div className={styles.stat}><b>{attention ? unreleasedTotal.toLocaleString("fa") : "…"}</b><span>نمرهٔ آماده</span></div>
    </div>
    {attendance && (sessions === null || sessionError || sessions.length > 0) && <div className="school-sessions">
      <div className={styles.sectionHead}><h3>جلسه‌های امروز</h3>
      <Link href={rootHref + (agenda ? "/calendar/agenda" : "/attendance")}>{agenda ? "برنامهٔ من" : "همهٔ جلسات"} ←</Link></div>
      {sessionError ? <p className={styles.empty} role="alert">{sessionError} <button type="button" onClick={() => retry((n) => n + 1)}>دریافت دوباره</button></p> : sessions === null ? <SkeletonRows count={3} label="در حال دریافت کلاس‌های امروز" /> : !sessions.length ? <p className={styles.empty}>امروز جلسه‌ای در برنامهٔ شما نیست. <Link href={rootHref + "/attendance"}>دیدن روزهای دیگر</Link></p> : <>
        {!next && <p className={styles.empty}>جلسهٔ جاری یا بعدیِ برقرار برای امروز ندارید؛ دفتر جلسات قبلی در دسترس است.</p>}
        <ul className={styles.rows}>{sessions.map((s) => <li key={s.id}>
          <span className={styles.time}><b>{clock(s.startMinute)}</b><small>تا {clock(s.endMinute)}</small></span>
          <div className={styles.rowInfo}><strong>{s.title}</strong><p>{s.classTitle} · {s.state === "cancelled" ? "لغوشده" : s.registerState === "finalized" ? "دفتر نهایی‌شده" : `${s.marked.toLocaleString("fa")} از ${s.students.toLocaleString("fa")} ${center === "academy" ? "کارآموز" : "هنرجو"} تعیین وضعیت شده‌اند`}</p></div>
          {s.state === "cancelled" ? <span className={styles.pill}>لغوشده</span> : s.id === next?.id ? <span className={styles.pillNow}>{s.startMinute <= minute(s.timezone) ? "الان" : "بعدی"}</span> : s.registerState === "finalized" ? <span className={styles.pillDone}>تمام شد</span> : <Link className={styles.rowLink} href={rootHref + "/attendance/" + s.id}>{s.canRecord ? "ثبت حضور" : "مشاهدهٔ دفتر"}</Link>}
        </li>)}</ul>
      </>}
    </div>}
    {classroom && (attention === null || workError || attention.length > 0) && <div className="school-review">
      <div className={styles.sectionHead}><h3>نیازمند بررسی</h3>
        {attention && attention.length > 0 && <span className={styles.pillSoon}>{attention.length.toLocaleString("fa")} مورد</span>}</div>
      {workError ? <p className={styles.empty} role="alert">{workError} <button type="button" onClick={() => retry((n) => n + 1)}>دریافت دوباره</button></p> : attention === null ? <SkeletonRows count={3} label="در حال دریافت تحویل‌ها و نمره‌ها" /> : !attention.length ? <p className={styles.empty}>همه‌چیز به‌روز است؛ تحویل منتظر ارزیابی یا نمرهٔ آمادهٔ انتشار ندارید.</p> : <ul className={styles.rows}>{attention.map(({ course, activity: a, pending, unreleased }) => <li key={a.id}>
        <span className={styles.tile}><NavIcon name="exam" /></span>
        <div className={styles.rowInfo}><strong>{a.title}</strong><p>{course.title} · {course.classTitle} · موعد {date(a.dueAt.slice(0, 10))}</p><small>{pending > 0 ? `${pending.toLocaleString("fa")} مورد منتظر ارزیابی` : ""}{pending > 0 && unreleased > 0 ? " · " : ""}{unreleased > 0 ? `${unreleased.toLocaleString("fa")} نتیجهٔ منتشرنشده` : ""}</small></div>
        <Link className={styles.rowLink} href={base(center) + "/" + course.id + "?tab=register&registerMode=grades&activity=" + a.id}>دفتر نمره</Link>
      </li>)}</ul>}
      {courses.length > 0 && <details className={styles.courseActions}><summary>ثبت حضور، نمره و تکلیف به تفکیک {center === "academy" ? "دوره" : "درس"}</summary>
        <ul className={styles.rows}>{courses.map((course) => {
          const href = base(center) + "/" + course.id;
          return <li key={course.id}><div className={styles.rowInfo}><strong>{course.title} · {course.classTitle}</strong></div><div className={styles.rowActions}>
            <Link className={styles.rowLink} href={href + "?tab=register&registerMode=attendance"}>دفتر حضور</Link>
            {course.canGrade && <Link className={styles.rowLink} href={href + "?tab=register&registerMode=grades"}>دفتر نمره</Link>}
            {course.canAssign && <Link className={styles.rowLink} href={href + "/activities/new"}>تعریف تکلیف</Link>}
          </div></li>;
        })}</ul>
      </details>}
    </div>}
  </section>;
}
