"use client";
import {
  useCallback,
  useRef,
  useState,
  useTransition,
  type FormEvent,
} from "react";
import { useRouter } from "next/navigation";
import type { components } from "../identity/schema";
import { useUnsavedChanges } from "../classroom/useUnsavedChanges";
type S = components["schemas"];
export function AppealPanel({
  center,
  attempt,
  report,
  versions,
  initial,
}: {
  center: string;
  attempt: string;
  report: S["MarkingReport"];
  versions: number[];
  initial: S["MarkingAppeal"][];
}) {
  const router = useRouter(),
    [refreshing, startTransition] = useTransition(),
    [discard, G] = useState(false),
    [appeals, A] = useState(initial),
    [question, Q] = useState(
      report.rows.find(
        (r) =>
          !initial.some(
            (a) =>
              a.questionId === r.questionId && a.version === report.version,
          ),
      )?.questionId ?? "",
    ),
    [text, T] = useState(""),
    [busy, B] = useState(false),
    [uncertain, U] = useState(false),
    [stale, X] = useState(false),
    [message, M] = useState(""),
    [lost, L] = useState(false),
    pending = useRef<S["AppealCommand"] | null>(null),
    inFlight = useRef(false),
    announce = useCallback((m: string) => M(m), []);
  useUnsavedChanges((Boolean(text) || uncertain) && !lost, announce);
  const latest = Math.max(...versions, 0),
    eligible = report.rows.filter(
      (r) =>
        !appeals.some(
          (a) => a.questionId === r.questionId && a.version === report.version,
        ),
    );
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (inFlight.current || stale || !question || !text.trim()) return;
    inFlight.current = true;
    B(true);
    M("");
    pending.current ??= {
      requestId: crypto.randomUUID(),
      version: report.version,
      questionId: question,
      text,
    };
    try {
      const r = await fetch(
        `/api/centers/${encodeURIComponent(center)}/attempts/${attempt}/appeals`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(pending.current),
        },
      );
      if (!r.ok) {
        if ([401, 403, 404].includes(r.status)) L(true);
        if (r.status === 409) X(true);
        if (r.status === 422) {
          pending.current = null;
          U(false);
        } else U(true);
        throw Error((await r.json()).message);
      }
      const a: S["MarkingAppeal"] = await r.json();
      A((old) =>
        old.some((v) => v.id === a.id)
          ? old.map((v) => (v.id === a.id ? a : v))
          : [...old, a],
      );
      Q(eligible.find((v) => v.questionId !== a.questionId)?.questionId ?? "");
      T("");
      pending.current = null;
      U(false);
      M("اعتراض به نسخهٔ مشخص کارنامه ثبت شد.");
    } catch (e) {
      if (pending.current) U(true);
      M(
        (e as Error).message ||
          "تأیید ثبت دریافت نشد؛ همان اعتراض را دوباره ارسال کنید.",
      );
    } finally {
      inFlight.current = false;
      B(false);
    }
  }
  async function refresh() {
    if (inFlight.current) return;
    inFlight.current = true;
    B(true);
    try {
      const r = await fetch(
        `/api/centers/${encodeURIComponent(center)}/attempts/${attempt}/result?version=${report.version}`,
        { cache: "no-store" },
      );
      if (!r.ok) throw Error((await r.json()).message);
      await r.json();
      T("");
      pending.current = null;
      U(false);
      X(false);
      G(false);
      startTransition(() => router.refresh());
    } catch (e) {
      M((e as Error).message || "بازخوانی ممکن نشد؛ پیش‌نویس شما حفظ شد.");
    } finally {
      inFlight.current = false;
      B(false);
    }
  }
  if (lost)
    return (
      <p>دسترسی ثبت یا مشاهدهٔ این اعتراض قطع شده است. دوباره وارد مرکز شوید.</p>
    );
  return (
    <section className="stack">
      <h2>اعتراض و پاسخ‌ها</h2>
      <p role="status">{message}</p>
      {appeals.map((a) => (
        <article className="review-appeal" key={a.id}>
          <h3>
            نسخهٔ {a.version.toLocaleString("fa")} ·{" "}
            {report.rows.find((r) => r.questionId === a.questionId)?.prompt ??
              "سؤال"}
          </h3>
          <p className="marking-prose">{a.text}</p>
          <p>{a.state === "open" ? "در انتظار بررسی" : "پاسخ داده شده"}</p>
          {a.reply && <p className="marking-prose">پاسخ: {a.reply}</p>}
        </article>
      ))}
      {report.version !== latest ? (
        <p>
          اعتراض تازه فقط به آخرین نسخهٔ منتشرشده ثبت می‌شود. آخرین نسخه را از
          فهرست کارنامه‌ها باز کنید.
        </p>
      ) : eligible.length > 0 ? (
        <form
          className="stack"
          aria-label="ثبت اعتراض به کارنامه"
          onSubmit={submit}
        >
          <fieldset
            className="marking-fields"
            disabled={busy || refreshing || uncertain || stale}
          >
            <legend>
              اعتراض تازه به نسخهٔ {report.version.toLocaleString("fa")}
            </legend>
            <label htmlFor="appeal-question">سؤال مورد اعتراض</label>
            <select
              id="appeal-question"
              name="question"
              value={question}
              onChange={(e) => Q(e.target.value)}
            >
              {eligible.map((r) => (
                <option key={r.questionId} value={r.questionId}>
                  {(report.rows.indexOf(r) + 1).toLocaleString("fa")} · {r.prompt}
                </option>
              ))}
            </select>
            <label htmlFor="appeal-text">توضیح اعتراض (الزامی)</label>
            <textarea
              id="appeal-text"
              name="text"
              rows={5}
              maxLength={5000}
              required
              value={text}
              onChange={(e) => {
                T(e.target.value);
                M("");
              }}
            />
          </fieldset>
          <p>
            برای هر سؤال در هر نسخه یک اعتراض ثبت می‌شود. متن ثبت‌شده در سوابق
            باقی می‌ماند.
          </p>
          <button type="submit" disabled={busy || refreshing || stale}>
            {pending.current ? "تلاش دوبارهٔ ثبت اعتراض" : "ثبت اعتراض"}
          </button>
        </form>
      ) : (
        <p>اعتراض‌های این نسخه ثبت شده‌اند.</p>
      )}
      {(Boolean(text) || uncertain) && (
        <label className="marking-confirm">
          <input
            type="checkbox"
            checked={discard}
            onChange={(e) => G(e.target.checked)}
          />{" "}
          از پیش‌نویس این پنجره صرف‌نظر می‌کنم.
        </label>
      )}
      <button
        type="button"
        disabled={
          busy || refreshing || ((Boolean(text) || uncertain) && !discard)
        }
        onClick={refresh}
      >
        بازخوانی وضعیت اعتراض‌ها
      </button>
      {(stale || uncertain) && (
        <p>
          پیش‌نویس شما حفظ شده است. اگر وضعیت در سرور تغییر کرده، متن را نگه
          دارید و صفحه را پس از بررسی بازخوانی کنید.
        </p>
      )}
    </section>
  );
}
