"use client";
import { useCallback, useRef, useState, type FormEvent } from "react";
import type { components } from "../identity/schema";
import { useUnsavedChanges } from "../classroom/useUnsavedChanges";
import { normalizeDigits } from "../../lib/locale";
import { points } from "../marking/Report";
type S = components["schemas"];
export type Evaluation = {
  requestId: string;
  scores: Record<string, number>;
  feedback: string;
  reason: string;
  reply: string;
  decision: "keep" | "revise";
};
export function EvaluationForm({
  task,
  mode,
  manual = true,
  submit,
  reload,
}: {
  task: S["MarkingTask"];
  mode: "review" | "resolve" | "appeal";
  manual?: boolean;
  submit: (v: Evaluation) => Promise<void>;
  reload: () => Promise<void>;
}) {
  const [scores, C] = useState<Record<string, string>>({}),
    [feedback, F] = useState(""),
    [reason, R] = useState(""),
    [reply, P] = useState(""),
    [decision, T] = useState<"keep" | "revise">("keep"),
    [busy, B] = useState(false),
    [uncertain, U] = useState(false),
    [stale, X] = useState(false),
    [discard, G] = useState(false),
    [message, M] = useState("");
  const pending = useRef<Evaluation | null>(null),
    inFlight = useRef(false),
    error = useRef<HTMLParagraphElement>(null),
    announce = useCallback((m: string) => M(m), []),
    dirty = Boolean(
      reason ||
      reply ||
      feedback ||
      Object.values(scores).some((v) => v !== ""),
    );
  useUnsavedChanges(dirty || uncertain, announce);
  const scoring = mode !== "appeal" || decision === "revise";
  async function save(e: FormEvent) {
    e.preventDefault();
    if (inFlight.current || stale) return;
    try {
      if (!pending.current) {
        const parsed: Record<string, number> = {};
        if (scoring)
          for (const c of task.rubric.criteria) {
            const t = normalizeDigits(scores[c.id] ?? "")
              .trim()
              .replace("٫", ".");
            if (!/^\d+(?:\.\d{1,2})?$/.test(t))
              throw Error(
                "نمرهٔ همهٔ معیارها را با حداکثر دو رقم اعشار وارد کنید؛ صفر نیز باید صریح باشد.",
              );
            const n = Math.round(Number(t) * 100);
            if (n > c.points100)
              throw Error("نمرهٔ معیار از بارم آن بیشتر است.");
            parsed[c.id] = n;
          }
        if (!reason.trim() || (mode === "appeal" && !reply.trim()))
          throw Error("دلیل داخلی و پاسخ الزامی را تکمیل کنید.");
        pending.current = {
          requestId: crypto.randomUUID(),
          scores: parsed,
          feedback: scoring ? feedback : "",
          reason,
          reply,
          decision,
        };
      }
    } catch (e) {
      M((e as Error).message);
      error.current?.focus();
      return;
    }
    inFlight.current = true;
    B(true);
    M("");
    try {
      await submit(pending.current);
      pending.current = null;
      C({});
      F("");
      R("");
      P("");
      U(false);
      M("تصمیم ثبت شد.");
    } catch (e) {
      const status = (e as Error & { status?: number }).status;
      if (status === 409) X(true);
      if (status === 422) {
        pending.current = null;
        U(false);
      } else U(true);
      M(
        (e as Error).message ||
          "تأیید ثبت دریافت نشد؛ همان تصمیم را دوباره ارسال کنید.",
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
      await reload();
      pending.current = null;
      C({});
      F("");
      R("");
      P("");
      U(false);
      X(false);
      G(false);
      M("وضعیت ثبت‌شده بازخوانی شد.");
    } catch (e) {
      M((e as Error).message || "بازخوانی ممکن نشد؛ پیش‌نویس شما حفظ شد.");
    } finally {
      inFlight.current = false;
      B(false);
    }
  }
  return (
    <form className="stack" aria-label="ثبت تصمیم بازبینی" onSubmit={save}>
      <p ref={error} role="status" tabIndex={-1}>
        {message}
      </p>
      {dirty && <p>پیش‌نویس این تصمیم هنوز ثبت نشده است.</p>}
      <fieldset
        className="marking-fields"
        disabled={busy || uncertain || stale}
      >
        <legend>
          {mode === "review"
            ? "ارزیابی مستقل دوم"
            : mode === "resolve"
              ? "جمع‌بندی اختلاف"
              : "پاسخ به اعتراض"}
        </legend>
        {mode === "appeal" && (
          <>
            <label htmlFor="appeal-decision">تصمیم اعتراض</label>
            <select
              id="appeal-decision"
              name="decision"
              value={decision}
              onChange={(e) => {
                T(e.target.value as "keep" | "revise");
                M("");
              }}
            >
              <option value="keep">حفظ نمرهٔ فعلی با پاسخ مستند</option>
              {manual && <option value="revise">اصلاح ارزیابی دستی</option>}
            </select>
            {!manual && (
              <p>
                نمرهٔ عینی از کلید ثابت محاسبه شده است. این گردش، کلید آزمون را
                تغییر نمی‌دهد.
              </p>
            )}
          </>
        )}
        {scoring &&
          task.rubric.criteria.map((c) => (
            <div className="stack" key={c.id}>
              <label htmlFor={"review-score-" + c.id}>
                {c.title} — از {points(c.points100)}
              </label>
              {c.guide && <p className="marking-prose">{c.guide}</p>}
              <input
                id={"review-score-" + c.id}
                name={c.id}
                inputMode="decimal"
                required
                value={scores[c.id] ?? ""}
                onChange={(e) => {
                  C({ ...scores, [c.id]: e.target.value });
                  M("");
                }}
              />
            </div>
          ))}
        {scoring && (
          <>
            <label htmlFor="review-feedback">بازخورد قابل انتشار</label>
            <textarea
              id="review-feedback"
              name="feedback"
              rows={4}
              maxLength={5000}
              value={feedback}
              onChange={(e) => F(e.target.value)}
            />
          </>
        )}
        {mode === "appeal" && (
          <>
            <label htmlFor="appeal-reply">
              پاسخ قابل مشاهده برای هنرجو (الزامی)
            </label>
            <textarea
              id="appeal-reply"
              name="reply"
              rows={4}
              maxLength={5000}
              required
              value={reply}
              onChange={(e) => P(e.target.value)}
            />
          </>
        )}
        <label htmlFor="review-reason">دلیل داخلی تصمیم (الزامی)</label>
        <textarea
          id="review-reason"
          name="reason"
          rows={3}
          maxLength={2000}
          required
          value={reason}
          onChange={(e) => R(e.target.value)}
        />
      </fieldset>
      <button type="submit" disabled={busy || stale}>
        {pending.current ? "تلاش دوبارهٔ ثبت تصمیم" : "ثبت تصمیم"}
      </button>
      <details>
        <summary>بازخوانی بدون ثبت پیش‌نویس</summary>
        {(dirty || uncertain) && (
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
          disabled={busy || ((dirty || uncertain) && !discard)}
          onClick={refresh}
        >
          بازخوانی وضعیت ثبت‌شده
        </button>
      </details>
    </form>
  );
}
