"use client";
import Link from "next/link";
import { ExamSteps } from "../exam-flow/Steps";
import {SelectedResult} from "./SelectedResult";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { components } from "../identity/schema";
type S = components["schemas"];
export const date = (v: string) =>
  new Intl.DateTimeFormat("fa-IR", {
    timeZone: "Asia/Tehran",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(v));
export function Lobby({
  center,
  value,
  selection,
}: {
  center: string;
  value: S["AttemptLobby"];
  selection:S["AttemptSelectionResult"]|null;
}) {
  const router = useRouter(),
    key = useRef<string | null>(null),
    [busy, B] = useState(false),
    [error, E] = useState("");
  async function start() {
    if (busy) return;
    B(true);
    E("");
    key.current ??= crypto.randomUUID();
    try {
      const r = await fetch(
        `/api/centers/${encodeURIComponent(center)}/participation/${value.examId}/start`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ requestId: key.current }),
        },
      );
      if (!r.ok) throw Error((await r.json()).message);
      const v: S["AttemptView"] = await r.json();
      router.push(`/workspace/${encodeURIComponent(center)}/attempts/${v.id}`);
    } catch (e) {
      E((e as Error).message);
      B(false);
    }
  }
  const root = `/workspace/${encodeURIComponent(center)}`;
  const active = value.attempts.find((attempt) => !attempt.submitted);
  return <article className="candidate-card candidate-lobby stack">
    <Link href={root + "/exams"}>بازگشت به آزمون‌های من</Link>
    <ExamSteps steps={["آمادگی", "پاسخ به سؤال‌ها", "تحویل آزمون"]} current={0}/>
    <div className="exam-flow-heading"><div><h1>{value.title}</h1><p>{active ? "آزمون شما شروع شده است؛ برای پاسخ‌گویی ادامه دهید." : "زمان و راهنمای آزمون را بررسی کنید و سپس شروع کنید."}</p></div></div>
    <dl className="candidate-facts">
      <div><dt>مدت آزمون</dt><dd>{value.minutes.toLocaleString("fa")} دقیقه</dd></div>
      <div><dt>شروع دسترسی</dt><dd>{date(value.opensAt)}</dd></div>
      <div><dt>آخرین مهلت</dt><dd>{date(value.closesAt)}</dd></div>
    </dl>
    {value.instructions && <section className="candidate-prose"><h2>پیش از شروع بخوانید</h2><p>{value.instructions}</p></section>}
    <div className="exam-flow-note"><p>با شروع آزمون، زمان محاسبه می‌شود و با بستن صفحه متوقف نمی‌شود.</p><p>پاسخ‌ها با دکمهٔ «ذخیره و سؤال بعدی» ثبت می‌شوند. در پایان، آزمون را تحویل دهید.</p>{value.canStart && !active && <p>در زمان دریافت این صفحه، حداکثر {Math.max(0, Math.min(value.minutes, Math.floor((Date.parse(value.closesAt)-Date.parse(value.serverNow))/60000))).toLocaleString("fa")} دقیقه تا پایان فرصت شما باقی بوده است. زمان دقیق پس از شروع نمایش داده می‌شود.</p>}</div>
    {error && <p role="alert">{error}</p>}
    <div className="exam-flow-actions">
      {active ? <Link className="button" href={`${root}/attempts/${active.id}`}>ادامهٔ آزمون</Link> : value.canStart ? <button type="button" disabled={busy} onClick={start}>{busy ? "در حال شروع…" : "شروع آزمون"}</button> : <p role="status">شروع آزمون اکنون ممکن نیست؛ مهلت دسترسی یا تعداد نوبت‌های مجاز پایان یافته است.</p>}
    </div>
    <details className="exam-flow-details"><summary>نوبت‌های شرکت و قوانین نتیجه</summary><p>حداکثر {value.maxAttempts.toLocaleString("fa")} نوبت شرکت · مبنای نتیجه: {value.resultSelection === "best" ? "بهترین نمرهٔ منتشرشده" : "آخرین نوبت تحویل‌شده"}</p>
      {value.attempts.map((attempt) => <p key={attempt.id}><Link href={`${root}/attempts/${attempt.id}`}>{attempt.submitted ? "رسید تحویل" : "ادامهٔ آزمون"} · نوبت {attempt.number.toLocaleString("fa")}</Link></p>)}
    </details>
    {(value.attempts.some((attempt)=>attempt.submitted)||!selection) && <SelectedResult value={selection} center={center}/>}
  </article>;
}
