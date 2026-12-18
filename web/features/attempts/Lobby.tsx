"use client";
import Link from "next/link";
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
  return (
    <article className="candidate-card stack">
      <h1>{value.title}</h1>
      <p className="candidate-prose">{value.instructions}</p>
      <dl className="candidate-facts">
        <div>
          <dt>آغاز دسترسی</dt>
          <dd>{date(value.opensAt)}</dd>
        </div>
        <div>
          <dt>پایان دسترسی شما</dt>
          <dd>{date(value.closesAt)}</dd>
        </div>
        <div>
          <dt>مدت پاسخ‌گویی</dt>
          <dd>{value.minutes.toLocaleString("fa")} دقیقه</dd>
        </div>
        <div>
          <dt>تلاش مجاز</dt>
          <dd>{value.maxAttempts.toLocaleString("fa")}</dd>
        </div>
      </dl>
      {value.canStart && <p className="candidate-start-summary">در زمان دریافت این صفحه، حداکثر {(Math.max(0, Math.min(value.minutes, Math.floor((Date.parse(value.closesAt) - Date.parse(value.serverNow)) / 60000)))).toLocaleString("fa")} دقیقه برای شروع و پاسخ‌گویی در دسترس بوده است. زمان دقیق پایان پس از شروع نمایش داده می‌شود.</p>}
      <p>
        زمان از لحظهٔ شروع محاسبه می‌شود و با بستن صفحه متوقف نمی‌شود. پایان
        پنجرهٔ دسترسی، مدت باقی‌مانده را محدود می‌کند.
      </p>
      {!selection&&<p>مبنای نتیجهٔ شما: <strong>{value.resultSelection==="best"?"بهترین نمرهٔ منتشرشده":"آخرین تلاش تحویل‌شده"}</strong></p>}
      <SelectedResult value={selection} center={center}/>
      <p role="alert">{error}</p>
      {value.attempts.map((a) => (
        <Link
          className="button"
          key={a.id}
          href={`/workspace/${encodeURIComponent(center)}/attempts/${a.id}`}
        >
          {a.submitted ? "مشاهدهٔ رسید تلاش" : "ادامهٔ تلاش"}{" "}
          {a.number.toLocaleString("fa")}
        </Link>
      ))}
      {value.canStart && (
        <button type="button" disabled={busy} onClick={start}>
          {busy ? "در حال شروع…" : "شروع آزمون"}
        </button>
      )}
      {!value.canStart && (
        <p>
          شروع تلاش جدید اکنون در دسترس نیست. زمان دسترسی و تعداد تلاش‌های
          مصرف‌شده را بررسی کنید.
        </p>
      )}
    </article>
  );
}
