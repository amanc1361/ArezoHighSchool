"use client";
import { SkeletonRows } from "./Skeleton";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { components } from "../identity/schema";
import { read, root, base, date, score, clock, type Activity, type Course, type Work } from "../classroom/types";
import type { Context, PublishedSession } from "../publications/types";
import { readPages } from "./read-pages";
import styles from "./today.module.css";
type S = components["schemas"];
type Task = { activity: Activity; course: Course; work: Work };
const pendingTask = ({ activity, work }: Task) => activity.kind === "assignment" && !work.learner.submissionVersion && !work.learner.publishedReview;
export function LearnerToday({ center, classroom, exams, agenda }: { center: string; agenda: boolean; classroom: boolean; exams: boolean }) {
  const [sessions, setSessions] = useState<PublishedSession[] | null>(null);
  const [scheduleError, setScheduleError] = useState(false);
  const [scheduleAttempt, retrySchedule] = useState(0);
  useEffect(() => {
    if (!agenda) return;
    const controller = new AbortController();
    const api = "/api/centers/" + encodeURIComponent(center) + "/calendar-agenda";
    setSessions(null);
    setScheduleError(false);
    async function today() {
      const context = await read<Context>(api + "/context", controller.signal);
      const query = new URLSearchParams({ startsOn: context.today, endsOn: context.today });
      const items = await readPages<PublishedSession>(api + "?" + query, controller.signal);
      if (!controller.signal.aborted) setSessions(items.sort((a, b) => a.startMinute - b.startMinute));
    }
    void today().catch(() => { if (!controller.signal.aborted) setScheduleError(true); });
    return () => controller.abort();
  }, [agenda, center, scheduleAttempt]);
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const [tests, setExams] = useState<S["AttemptLobby"][] | null>(null);
  const [error, fail] = useState("");
  const [examError, failExam] = useState("");
  const [attempt, retry] = useState(0);
  const [filter, setFilter] = useState<"pending" | "submitted" | "feedback" | "grades">("pending");
  useEffect(() => {
    const abort = new AbortController();
    setTasks(null); setExams(null); fail(""); failExam("");
    if (classroom) void (async () => {
      try {
        const courses = await readPages<Course>(root(center), abort.signal);
        const rows: Task[] = [];
        for (const course of courses.filter((c) => c.active && !c.staff)) {
          const activities = await readPages<Activity>(root(center) + "/courses/" + course.id + "/activities", abort.signal);
          for (const activity of activities.filter((a) => a.state === "published" && a.opensAt.slice(0, 10) <= course.today)) {
            const work = await read<Work>(root(center) + "/activities/" + activity.id + "/work", abort.signal);
            if (activity.kind === "assignment" || work.learner.publishedReview) rows.push({ activity, course, work });
          }
        }
        if (!abort.signal.aborted) setTasks(rows.sort((a, b) => a.activity.dueAt.localeCompare(b.activity.dueAt)));
      } catch (e) { if (!abort.signal.aborted) fail(e instanceof Error ? e.message : "تکالیف دریافت نشدند."); }
    })();
    if (exams) void (async () => {
      try {
        const api = `/api/centers/${encodeURIComponent(center)}`;
        const rows = await readPages<S["ExamSummary"]>(api + "/exams", abort.signal);
        const lobbies: S["AttemptLobby"][] = [];
        for (const exam of rows.filter((e) => e.published)) {
          const lobby = await read<S["AttemptLobby"]>(api + "/participation/" + exam.id, abort.signal);
          if (lobby.canStart || lobby.attempts.some((a) => !a.submitted) || Date.parse(lobby.opensAt) > Date.parse(lobby.serverNow)) lobbies.push(lobby);
        }
        if (!abort.signal.aborted) setExams(lobbies.sort((a, b) => a.opensAt.localeCompare(b.opensAt)));
      } catch (e) { if (!abort.signal.aborted) failExam(e instanceof Error ? e.message : "آزمون‌ها دریافت نشدند."); }
    })();
    return () => abort.abort();
  }, [center, classroom, exams, attempt]);
  const visible = tasks?.filter((task) => filter === "pending" ? pendingTask(task) : filter === "submitted" ? task.work.learner.submissionVersion > 0 : filter === "grades" ? !!task.work.learner.publishedReview : !!task.work.learner.publishedReview?.feedback);
  const rootHref = `/workspace/${encodeURIComponent(center)}`;
  const pending = tasks?.filter(pendingTask) ?? [];
  const nowMinute = (() => { const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Tehran", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date()); return Number(parts.find((part) => part.type === "hour")?.value) * 60 + Number(parts.find((part) => part.type === "minute")?.value); })();
  const nextSession = sessions?.find((session) => session.state !== "cancelled" && session.endMinute > nowMinute);
  const heroTask = pending[0];
  const heroExam = tests?.[0];
  return <section className={styles.today + " today-panel"} aria-label="کارهای پیش روی من">
    {nextSession ? <div className={styles.hero}>
      <span className={styles.tag}><i />کلاس بعدی امروز · {clock(nextSession.startMinute)}</span>
      <h2>{nextSession.snapshot.offeringTitle}</h2>
      <p>{nextSession.snapshot.instructorTitles.join("، ")} · {nextSession.snapshot.spaceTitle}</p>
      <div className={styles.heroRow}>
        <div className={styles.heroMeta}>{clock(nextSession.startMinute)} تا {clock(nextSession.endMinute)}<span>{pending.length ? `${pending.length.toLocaleString("fa")} تکلیف تحویل‌نشده هم دارید` : "تکلیف تحویل‌نشده‌ای ندارید"}</span></div>
        <Link className={styles.heroButton} href={rootHref + "/calendar/agenda"}>برنامهٔ امروز</Link>
      </div>
    </div> : heroTask ? <div className={styles.hero}>
      <span className={styles.tag}><i />تکلیف در پیش · موعد {date(heroTask.activity.dueAt.slice(0, 10))}</span>
      <h2>{heroTask.activity.title}</h2>
      <p>{heroTask.course.title}</p>
      <div className={styles.heroRow}>
        <div className={styles.heroMeta}>هنوز تحویل نشده<span>امکان تحویل تا مهلت هست</span></div>
        <Link className={styles.heroButton} href={base(center) + "/" + heroTask.course.id + "/activities/" + heroTask.activity.id + "/work"}>تحویل تکلیف</Link>
      </div>
    </div> : heroExam ? <div className={styles.hero}>
      <span className={styles.tag}><i />آزمون پیش رو</span>
      <h2>{heroExam.title}</h2>
      <p>{heroExam.minutes.toLocaleString("fa")} دقیقه · {heroExam.canStart ? "امکان شروع دارید" : "هنوز آغاز نشده است"}</p>
      <div className={styles.heroRow}>
        <div className={styles.heroMeta}>امروز کلاس و تکلیف فوری ندارید<span>برای آزمون آماده شوید</span></div>
        <Link className={styles.heroButton} href={rootHref + "/exams/" + heroExam.examId + "/participate"}>ورود به آزمون</Link>
      </div>
    </div> : (sessions !== null || tasks !== null) && <div className={styles.hero}>
      <span className={styles.tag}><i />امروز</span>
      <h2>روز آرامی در پیش دارید</h2>
      <p>کلاس، تکلیف فوری یا آزمون پیش رو ندارید.</p>
      <div className={styles.heroRow}>
        <div className={styles.heroMeta}>همه‌چیز به‌روز است<span>{center === "academy" ? "دوره‌هایتان را مرور کنید" : "درس‌هایتان را مرور کنید"}</span></div>
        <Link className={styles.heroButton} href={rootHref + "/classroom"}>{center === "academy" ? "دوره‌های من" : "درس‌های من"}</Link>
      </div>
    </div>}
    <div className={styles.stats}>
      <div className={styles.stat + (pending.length ? " " + styles.statHot : "")}><b>{tasks ? pending.length.toLocaleString("fa") : "…"}</b><span>تکلیف در پیش</span></div>
      <div className={styles.stat}><b>{tests ? tests.length.toLocaleString("fa") : "…"}</b><span>آزمون پیش رو</span></div>
      <div className={styles.stat}><b>{sessions ? sessions.filter((session) => session.state !== "cancelled").length.toLocaleString("fa") : "…"}</b><span>کلاس امروز</span></div>
    </div>
    {agenda && (sessions === null || scheduleError || sessions.length > 0) && <>
      <div className={styles.sectionHead}><h3>کلاس‌های امروز</h3><Link href={rootHref + "/calendar/agenda"}>همهٔ هفته ←</Link></div>
      {scheduleError ? <p className={styles.empty} role="alert">برنامه دریافت نشد. <button onClick={() => retrySchedule((n) => n + 1)}>تلاش دوباره</button></p>
        : !sessions ? <p className={styles.empty} role="status">دریافت برنامه…</p>
        : !sessions.length ? <p className={styles.empty}>برای امروز جلسه‌ای منتشر نشده است.</p>
        : <ul className={styles.rows}>{sessions.map((session) => <li key={session.id}>
          <span className={styles.time}><b>{clock(session.startMinute)}</b><small>تا {clock(session.endMinute)}</small></span>
          <div className={styles.rowInfo}><strong>{session.snapshot.offeringTitle}</strong><p>{session.snapshot.instructorTitles.join("، ")} · {session.snapshot.spaceTitle}</p></div>
          {session.state === "cancelled" ? <span className={styles.pill}>لغوشده</span> : session.id === nextSession?.id ? <span className={styles.pillNow}>بعدی</span> : null}
        </li>)}</ul>}
    </>}
    {classroom && (tasks === null || error || tasks.length > 0) && <>
      <div className={styles.sectionHead}><h3>کارهای من</h3><Link href={rootHref + "/classroom"}>{center === "academy" ? "همهٔ دوره‌ها" : "همهٔ درس‌ها"} ←</Link></div>
      {tasks && <nav className={styles.filters} aria-label="وضعیت تکالیف">
        {([{ value: "pending", title: "بدون تحویل", count: pending.length }, { value: "submitted", title: "تحویل‌شده", count: tasks.filter((t) => t.work.learner.submissionVersion > 0).length }, { value: "grades", title: "نتایج منتشرشده", count: tasks.filter((t) => t.work.learner.publishedReview).length }, { value: "feedback", title: "بازخورد دبیر", count: tasks.filter((t) => t.work.learner.publishedReview?.feedback).length }] as const).map((item) => <button key={item.value} type="button" aria-pressed={filter === item.value} onClick={() => setFilter(item.value)}>{item.title} · {item.count.toLocaleString("fa")}</button>)}
      </nav>}
      {error ? <p className={styles.empty} role="alert">{error} <button type="button" onClick={() => retry((n) => n + 1)}>دریافت دوباره</button></p> : tasks === null ? <SkeletonRows count={3} label="در حال دریافت تکالیف" /> : !visible?.length ? <p className={styles.empty}>موردی در این وضعیت پیدا نشد.</p> : <ul className={styles.rows}>{visible.map(({ activity: a, course, work }) => <li key={a.id}>
        <span className={styles.tile}>{course.title.charAt(0)}</span>
        <div className={styles.rowInfo}><strong>{a.title}</strong><p>{course.title} · موعد {date(a.dueAt.slice(0, 10))}</p>
        {work.learner.publishedReview ? <small>{work.learner.publishedReview.status === "exempt" ? "معاف" : "نمره " + score(work.learner.publishedReview.score) + " از " + score(a.maxScore)}{work.learner.publishedReview.feedback ? " · بازخورد دبیر منتشر شده" : ""}</small>
        : work.learner.submissionVersion > 0 ? <small>{work.learner.late ? "تحویل شده با تأخیر" : "تحویل شده"}</small>
        : <small>{a.dueAt.slice(0, 10) < course.today ? "مهلت گذشته؛ تحویل نشده" : "تحویل نشده"}{!a.canSubmit ? " · ارسال اکنون در دسترس نیست" : ""}</small>}</div>
        <Link className={styles.rowLink} href={base(center) + "/" + course.id + "/activities/" + a.id + "/work"}>{work.learner.publishedReview?.feedback ? "بازخورد" : work.learner.publishedReview ? "نتیجه" : work.learner.submissionVersion > 0 ? "تحویل من" : a.canSubmit ? "تحویل" : "مشاهده"}</Link>
      </li>)}</ul>}
    </>}
    {exams && (tests === null || examError || tests.length > 0) && <>
      <div className={styles.sectionHead}><h3>آزمون‌های پیش رو</h3><Link href={rootHref + "/exams"}>همهٔ آزمون‌ها ←</Link></div>
      {examError ? <p className={styles.empty} role="alert">{examError} <button type="button" onClick={() => retry((n) => n + 1)}>دریافت دوباره</button></p> : tests === null ? <SkeletonRows count={3} label="در حال دریافت آزمون‌ها" /> : !tests.length ? <p className={styles.empty}>آزمون پیش رو یا تلاش ناتمامی پیدا نشد.</p> : <ul className={styles.rows}>{tests.map((exam) => <li key={exam.examId}>
        <span className={styles.tileWarm}>✓</span>
        <div className={styles.rowInfo}><strong>{exam.title}</strong><p>{exam.minutes.toLocaleString("fa")} دقیقه</p></div>
        <Link className={styles.rowLink} href={rootHref + "/exams/" + exam.examId + "/participate"}>{exam.attempts.some((a) => !a.submitted) ? "ادامهٔ آزمون" : exam.canStart ? "شروع آزمون" : "زمان آزمون"}</Link>
      </li>)}</ul>}
    </>}
  </section>;
}
