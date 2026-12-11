"use client";
import { useState } from "react";
import Link from "next/link";
import type { components } from "../identity/schema";
import { EvaluationForm, type Evaluation } from "./Evaluation";
import { ReviewAnswer } from "./Answer";
import { points } from "../marking/Report";
type S = components["schemas"];
export const stateLabel: Record<string, string> = {
  requested: "در انتظار ارزیاب دوم",
  conflict: "در انتظار حل اختلاف",
  confirmed: "تأیید نمرهٔ اولیه",
  resolved: "اختلاف حل شد",
  open: "در انتظار بررسی اعتراض",
  closed: "اعتراض پاسخ داده شد",
};
async function request<T>(url: string, body?: unknown): Promise<T> {
  const r = await fetch(url, {
    cache: "no-store",
    ...(body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : {}),
  });
  if (!r.ok) {
    const e = Error((await r.json()).message) as Error & { status: number };
    e.status = r.status;
    throw e;
  }
  return r.json();
}
export function ReviewScreen({
  center,
  initial,
}: {
  center: string;
  initial: S["MarkingReview"];
}) {
  const [view, V] = useState(initial),
    [lost, L] = useState(false),
    api = `/api/centers/${encodeURIComponent(center)}/reviews/${initial.id}`,
    root = `/workspace/${encodeURIComponent(center)}/reviewing`;
  async function run(body?: Evaluation) {
    try {
      if (body)
        V(
          await request<S["MarkingReview"]>(
            api + (view.canResolve ? "/resolve" : "/assess"),
            {
              requestId: body.requestId,
              expectedRevision: view.revision,
              scores: body.scores,
              feedback: body.feedback,
              reason: body.reason,
            },
          ),
        );
      else V(await request<S["MarkingReview"]>(api));
    } catch (e) {
      if ([401, 403, 404].includes((e as Error & { status: number }).status))
        L(true);
      throw e;
    }
  }
  if (lost)
    return <p>دسترسی این بازبینی قطع شده است. دوباره وارد مرکز شوید.</p>;
  return (
    <article className="marking-card stack">
      <h1>{view.title}</h1>
      <p>بازبینی بی‌نام · {stateLabel[view.state]}</p>
      <ReviewAnswer
        task={view.task}
        files={view.files}
        center={center}
        api={api}
      />
      {view.state === "requested" && (
        <p>
          نمره و بازخورد مصحح اولیه پیش از ثبت ارزیابی مستقل نمایش داده نمی‌شود.
        </p>
      )}
      {view.primary && view.secondary && (
        <section className="stack">
          <h2>مقایسهٔ ارزیابی‌ها</h2>
          <p>
            نمرهٔ اولیه: {points(view.primary.score100)} · نمرهٔ دوم:{" "}
            {points(view.secondary.score100)}
          </p>
          <ul>
            {view.task.rubric.criteria.map((c) => (
              <li key={c.id}>
                {c.title}: اولیه{" "}
                {points(view.primary?.criteria?.[c.id] ?? null)} · دوم{" "}
                {points(view.secondary?.criteria?.[c.id] ?? null)}
              </li>
            ))}
          </ul>
          <p className="marking-prose">
            بازخورد اولیه: {view.primary.feedback || "—"}
          </p>
          <p className="marking-prose">
            بازخورد دوم: {view.secondary.feedback || "—"}
          </p>
        </section>
      )}
      {view.final && <p>نمرهٔ نهایی حل اختلاف: {points(view.final.score100)}</p>}
      {view.canReview || view.canResolve ? (
        <EvaluationForm
          key={view.state}
          task={view.task}
          mode={view.canResolve ? "resolve" : "review"}
          submit={run}
          reload={() => run()}
        />
      ) : (
        <p>
          {view.state === "requested" || view.state === "conflict"
            ? "این مرحله باید توسط ارزیاب مستقل دیگری انجام شود."
            : "بازبینی پایان یافته است. انتشار نسخهٔ تازهٔ کارنامه اختیار جداگانه می‌خواهد."}
        </p>
      )}
      <Link href={root}>بازگشت به صف بازبینی و اعتراض</Link>
    </article>
  );
}
export function AppealScreen({
  center,
  initial,
}: {
  center: string;
  initial: S["AppealDetail"];
}) {
  const [view, V] = useState(initial),
    [lost, L] = useState(false),
    api = `/api/centers/${encodeURIComponent(center)}/appeals/${initial.appeal.id}`,
    a = view.appeal;
  async function run(body?: Evaluation) {
    try {
      if (body)
        V(
          await request<S["AppealDetail"]>(api + "/decide", {
            requestId: body.requestId,
            expectedRevision: a.revision,
            expectedSheetRevision: view.sheetRevision,
            decision: body.decision,
            scores: body.scores,
            feedback: body.feedback,
            reply: body.reply,
            reason: body.reason,
          }),
        );
      else V(await request<S["AppealDetail"]>(api));
    } catch (e) {
      if ([401, 403, 404].includes((e as Error & { status: number }).status))
        L(true);
      throw e;
    }
  }
  if (lost) return <p>دسترسی این اعتراض قطع شده است. دوباره وارد مرکز شوید.</p>;
  return (
    <article className="marking-card stack">
      <h1>{view.title}</h1>
      <p>
        اعتراض به نسخهٔ {a.version.toLocaleString("fa")} · {stateLabel[a.state]}
      </p>
      <p className="marking-prose">{a.text}</p>
      <p>
        نمره در نسخهٔ مورد اعتراض: {points(view.published.score100)} · نمرهٔ فعلی
        ارزیابی: {points(view.mark.score100)}
      </p>
      {view.task && (
        <ReviewAnswer
          task={view.task}
          files={view.files}
          center={center}
          api={api}
        />
      )}
      <p>
        پاسخ اعتراض برای هنرجو نمایش داده می‌شود. اصلاح نمره تا انتشار صریح
        کارنامهٔ تازه، نتیجهٔ قبلی را تغییر نمی‌دهد.
      </p>
      {view.canDecide && view.task ? (
        <EvaluationForm
          task={view.task}
          manual={view.mark.manual}
          mode="appeal"
          submit={run}
          reload={() => run()}
        />
      ) : (
        <p>
          {a.state === "open"
            ? "بررسی‌کنندهٔ این اعتراض باید از مصحح نمره مستقل باشد."
            : "تصمیم ثبت‌شده: " +
              (a.decision === "revise" ? "اصلاح ارزیابی" : "حفظ نمره")}
        </p>
      )}
      {a.reply && (
        <section>
          <h2>پاسخ ثبت‌شده به هنرجو</h2>
          <p className="marking-prose">{a.reply}</p>
        </section>
      )}
      <Link href={`/workspace/${encodeURIComponent(center)}/reviewing`}>
        بازگشت به صف بازبینی و اعتراض
      </Link>
    </article>
  );
}
