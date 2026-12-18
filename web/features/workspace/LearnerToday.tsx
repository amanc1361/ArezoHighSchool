"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { components } from "../identity/schema";
import { read, root, base, date, type Activity, type Course, type Work } from "../classroom/types";
import { readPages } from "./read-pages";
import styles from "./today.module.css";
type S = components["schemas"];
type Task = { activity: Activity; course: Course; work: Work };
const pendingTask = ({ activity, work }: Task) => activity.kind === "assignment" && !work.learner.submissionVersion && !work.learner.publishedReview;
export function LearnerToday({ center, classroom, exams }: { center: string; classroom: boolean; exams: boolean }) {
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const [tests, setExams] = useState<S["AttemptLobby"][] | null>(null);
  const [error, fail] = useState("");
  const [examError, failExam] = useState("");
  const [attempt, retry] = useState(0);
  const [filter, setFilter] = useState<"pending" | "submitted" | "feedback">("pending");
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
            if (activity.kind === "assignment" || work.learner.publishedReview?.feedback) rows.push({ activity, course, work });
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
  const visible = tasks?.filter((task) => filter === "pending" ? pendingTask(task) : filter === "submitted" ? task.work.learner.submissionVersion > 0 : !!task.work.learner.publishedReview?.feedback);
  const rootHref = `/workspace/${encodeURIComponent(center)}`;
  return <section className={styles.today} aria-label="کارهای پیش روی من">
    <h2>کارهای پیش روی من</h2>
    {classroom && <>
      {tasks && <nav className={styles.filters} aria-label="وضعیت تکالیف">
        {([{ value: "pending", title: "بدون تحویل", count: tasks.filter(pendingTask).length }, { value: "submitted", title: "تحویل‌شده", count: tasks.filter((t) => t.work.learner.submissionVersion > 0).length }, { value: "feedback", title: "بازخورد دبیر", count: tasks.filter((t) => t.work.learner.publishedReview?.feedback).length }] as const).map((item) => <button key={item.value} type="button" aria-pressed={filter === item.value} onClick={() => setFilter(item.value)}>{item.title} · {item.count.toLocaleString("fa")}</button>)}
      </nav>}
      {error ? <p role="alert">{error} <button type="button" onClick={() => retry((n) => n + 1)}>دریافت دوباره</button></p> : tasks === null ? <p role="status">در حال دریافت تکالیف…</p> : !visible?.length ? <p>موردی در این وضعیت پیدا نشد.</p> : <ul className={styles.rows}>{visible.map(({ activity: a, course, work }) => <li key={a.id}>
        <div><strong>{a.title}</strong><p>{course.title} · موعد {date(a.dueAt.slice(0, 10))} · {a.dueAt.slice(11)}</p><small>{work.learner.publishedReview?.feedback ? "بازخورد دبیر منتشر شده" : work.learner.submissionVersion > 0 ? work.learner.late ? "تحویل شده با تأخیر" : "تحویل شده" : a.dueAt.slice(0, 10) < course.today ? "مهلت گذشته؛ تحویل نشده" : "تحویل نشده"}{!a.canSubmit && !work.learner.publishedReview && !work.learner.submissionVersion ? " · ارسال اکنون در دسترس نیست" : ""}</small></div>
        <Link href={base(center) + "/" + course.id + "/activities/" + a.id + "/work"}>{work.learner.publishedReview?.feedback ? "دیدن بازخورد" : work.learner.submissionVersion > 0 ? "دیدن تحویل ثبت‌شده" : a.canSubmit ? "بازکردن و تحویل تکلیف" : "مشاهدهٔ تکلیف"}</Link>
      </li>)}</ul>}
    </>}
    {exams && <>
      <h3>آزمون‌های پیش رو</h3>
      {examError ? <p role="alert">{examError} <button type="button" onClick={() => retry((n) => n + 1)}>دریافت دوباره</button></p> : tests === null ? <p role="status">در حال دریافت آزمون‌ها…</p> : !tests.length ? <p>آزمون پیش رو یا تلاش ناتمامی پیدا نشد.</p> : <ul className={styles.rows}>{tests.map((exam) => <li key={exam.examId}>
        <div><strong>{exam.title}</strong><p>{exam.minutes.toLocaleString("fa")} دقیقه · {exam.attempts.some((a) => !a.submitted) ? "تلاش ناتمام" : exam.canStart ? "امکان شروع" : "هنوز آغاز نشده"}</p></div>
        <Link href={rootHref + "/exams/" + exam.examId + "/participate"}>مشاهدهٔ زمان و ورود به آزمون</Link>
      </li>)}</ul>}
    </>}
    {classroom && <Link href={rootHref + "/classroom"}>همهٔ درس‌های من</Link>}
  </section>;
}
