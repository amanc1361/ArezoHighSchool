"use client";
import { PrintButton } from "../printing/PrintButton";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import type { components } from "../identity/schema";
import { normalizeDigits } from "../../lib/locale";
import { useUnsavedChanges } from "../classroom/useUnsavedChanges";
import { QuestionPreview } from "../questions/Preview";
import { ReportTable, points } from "./Report";
type S = components["schemas"];
function numeric(text: string, max: number) {
  const t = normalizeDigits(text).trim().replace("٫", ".");
  if (!/^\d+(?:\.\d{1,2})?$/.test(t))
    throw Error(
      "نمرهٔ هر معیار را با حداکثر دو رقم اعشار وارد کنید؛ صفر را نیز صریح بنویسید.",
    );
  const value = Math.round(Number(t) * 100);
  if (value > max) throw Error("نمرهٔ معیار نمی‌تواند از بارم آن بیشتر باشد.");
  return value;
}
export function MarkingEditor({
  center,
  initial,
  reviewPermission = false,
}: {
  center: string;
  initial: S["MarkingSheet"];
  reviewPermission?: boolean;
}) {
  const firstId = initial.tasks[0]?.question.id ?? "";
  const firstMark = initial.marks.find((m) => m.questionId === firstId);
  const values = (criteria: Record<string, number> = {}) =>
    Object.fromEntries(
      Object.entries(criteria).map(([id, n]) => [id, String(n / 100)]),
    );
  const [sheet, V] = useState(initial),
    [selected, T] = useState(initial.tasks[0]?.question.id ?? ""),
    [scores, C] = useState<Record<string, string>>(() =>
      values(firstMark?.criteria),
    ),
    [feedback, F] = useState(firstMark?.feedback ?? ""),
    [reason, R] = useState(""),
    [releaseReason, P] = useState(""),
    [confirmed, Q] = useState(false),
    [busy, B] = useState(false),
    [dirty, D] = useState(false),
    [message, M] = useState(""),
    [stale, X] = useState(false),
    [uncertain, U] = useState(false),
    [discard, G] = useState(false),
    [lost, L] = useState(false),
    [published, Z] = useState<S["MarkingReport"] | null>(null);
  const api = `/api/centers/${encodeURIComponent(center)}/marking/${initial.id}`,
    pending = useRef<{ question: string; body: S["MarkingAssessment"] } | null>(
      null,
    ),
    publication = useRef<S["MarkingPublication"] | null>(null),
    reviewRequest = useRef<S["MarkingPublication"] | null>(null),
    inFlight = useRef(false),
    heading = useRef<HTMLHeadingElement>(null),
    error = useRef<HTMLParagraphElement>(null);
  const task = sheet.tasks.find((t) => t.question.id === selected),
    announce = useCallback((text: string) => M(text), []);
  useUnsavedChanges(
    (dirty ||
      Boolean(reason.trim()) ||
      Boolean(releaseReason.trim()) ||
      uncertain) &&
      !lost,
    announce,
  );
  useEffect(() => {
    heading.current?.focus();
  }, [selected]);
  function resetDraft(next: S["MarkingSheet"], id: string) {
    const m = next.marks.find((m) => m.questionId === id);
    C(values(m?.criteria));
    F(m?.feedback ?? "");
    R("");
    D(false);
    G(false);
  }
  function install(next: S["MarkingSheet"]) {
    V(next);
    resetDraft(next, selected);
  }
  function choose(id: string) {
    T(id);
    resetDraft(sheet, id);
  }
  function edit() {
    D(true);
    Q(false);
    M("");
  }
  async function request(url: string, init?: RequestInit) {
    const r = await fetch(url, { cache: "no-store", ...init });
    if (!r.ok) {
      if ([401, 403, 404].includes(r.status)) L(true);
      if (r.status === 409) X(true);
      const e = Error((await r.json()).message) as Error & { status: number };
      e.status = r.status;
      throw e;
    }
    return r;
  }
  async function save(e: FormEvent) {
    e.preventDefault();
    if (!task || inFlight.current || stale) return;
    let cmd = pending.current;
    try {
      if (!cmd) {
        const parsed = Object.fromEntries(
          task.rubric.criteria.map((c) => [
            c.id,
            numeric(scores[c.id] ?? "", c.points100),
          ]),
        );
        if (!reason.trim()) throw Error("دلیل ارزیابی را وارد کنید.");
        cmd = {
          question: selected,
          body: {
            requestId: crypto.randomUUID(),
            expectedRevision: sheet.revision,
            scores: parsed,
            feedback,
            reason,
          },
        };
        pending.current = cmd;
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
      const next: S["MarkingSheet"] = await (
        await request(api + "/assess/" + cmd.question, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(cmd.body),
        })
      ).json();
      install(next);
      pending.current = null;
      D(false);
      R("");
      U(false);
      Q(false);
      M("ارزیابی ذخیره شد.");
    } catch (e) {
      const status = (e as Error & { status?: number }).status;
      if (status === 422) {
        pending.current = null;
        U(false);
      } else U(true);
      M(
        (e as Error).message ||
          "تأیید ثبت دریافت نشد؛ برای ارسال دوبارهٔ همین ارزیابی تلاش دوباره را بزنید.",
      );
    } finally {
      inFlight.current = false;
      B(false);
    }
  }
  async function requestReview() {
    if (
      inFlight.current ||
      dirty ||
      !reason.trim() ||
      releaseReason.trim() ||
      sheet.reviewBlocked
    )
      return;
    inFlight.current = true;
    B(true);
    M("");
    reviewRequest.current ??= {
      requestId: crypto.randomUUID(),
      expectedRevision: sheet.revision,
      reason,
    };
    try {
      await request(api + "/review/" + selected, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(reviewRequest.current),
      });
      const next: S["MarkingSheet"] = await (await request(api)).json();
      install(next);
      reviewRequest.current = null;
      U(false);
      Q(false);
      M("درخواست بازبینی مستقل ثبت شد.");
    } catch (e) {
      if ((e as Error & { status?: number }).status === 422) {
        reviewRequest.current = null;
        U(false);
      } else U(true);
      M(
        (e as Error).message ||
          "تأیید درخواست دریافت نشد؛ همان درخواست را دوباره ارسال کنید.",
      );
    } finally {
      inFlight.current = false;
      B(false);
    }
  }
  async function reload() {
    if (inFlight.current) return;
    inFlight.current = true;
    B(true);
    try {
      const next: S["MarkingSheet"] = await (await request(api)).json();
      install(next);
      pending.current = null;
      publication.current = null;
      reviewRequest.current = null;
      U(false);
      X(false);
      P("");
      Q(false);
      D(false);
      R("");
      M("وضعیت ثبت‌شده بازخوانی شد.");
    } catch (e) {
      M((e as Error).message || "بازخوانی ممکن نشد؛ پیش‌نویس شما حفظ شد.");
    } finally {
      inFlight.current = false;
      B(false);
    }
  }
  async function publish() {
    if (
      inFlight.current ||
      dirty ||
      reason.trim() ||
      pending.current ||
      !confirmed
    )
      return;
    inFlight.current = true;
    B(true);
    publication.current ??= {
      requestId: crypto.randomUUID(),
      expectedRevision: sheet.revision,
      reason: releaseReason,
    };
    try {
      const result: S["MarkingReport"] = await (
        await request(api + "/publish", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(publication.current),
        })
      ).json();
      Z(result);
      V((s) => ({
        ...s,
        publishedVersion: result.version,
        publishedRevision: result.revision,
      }));
      P("");
      Q(false);
      U(false);
      publication.current = null;
      M("نسخهٔ " + result.version.toLocaleString("fa") + " کارنامه منتشر شد.");
    } catch (e) {
      const status = (e as Error & { status?: number }).status;
      if (status === 422) {
        publication.current = null;
        U(false);
      } else U(true);
      M(
        (e as Error).message ||
          "تأیید انتشار دریافت نشد. همان دکمه را برای تلاش دوباره بزنید.",
      );
    } finally {
      inFlight.current = false;
      B(false);
    }
  }
  if (lost)
    return (
      <article className="marking-card">
        <h1>دسترسی تصحیح قطع شد</h1>
        <p role="alert">{message}</p>
      </article>
    );
  const hasDraft =
    dirty ||
    Boolean(reason.trim()) ||
    Boolean(releaseReason.trim()) ||
    uncertain;
  return (
    <article className="marking-card stack">
      <h1>{sheet.title}</h1>
      <p>پاسخ‌برگ بی‌نام · کد {sheet.id.slice(0, 8)}</p>
      <p>
        نسخهٔ ارزیابی: {sheet.revision.toLocaleString("fa")} · آخرین کارنامه:{" "}
        {sheet.publishedVersion
          ? sheet.publishedVersion.toLocaleString("fa")
          : "منتشر نشده"}
      </p>
      {sheet.publishedVersion > 0 &&
        sheet.publishedRevision !== sheet.revision && (
          <p>
            ارزیابی تغییر کرده است. کارنامهٔ منتشرشده تا انتشار نسخهٔ تازه، نمرهٔ
            قبلی را نشان می‌دهد.
          </p>
        )}
      <p ref={error} tabIndex={-1} role="status">
        {message}
      </p>
      {(dirty || reason.trim()) && (
        <p>تغییرات ارزیابی یا دلیل آن هنوز ثبت نشده است.</p>
      )}
      {sheet.canGrade && sheet.tasks.length > 0 && (
        <>
          <nav className="marking-task-tabs" aria-label="سؤال‌های ارزیابی دستی">
            {sheet.tasks.map((t, i) => (
              <button
                type="button"
                key={t.question.id}
                aria-pressed={t.question.id === selected}
                disabled={
                  busy || dirty || Boolean(reason.trim()) || uncertain || stale
                }
                onClick={() => choose(t.question.id)}
              >
                ارزیابی {(i + 1).toLocaleString("fa")} ·{" "}
                {points(
                  sheet.marks.find((m) => m.questionId === t.question.id)
                    ?.score100 ?? null,
                )}
              </button>
            ))}
          </nav>
          {task && (
            <section className="marking-work">
              <div className="stack">
                <h2 ref={heading} tabIndex={-1}>
                  پاسخ و راهنمای ارزیابی
                </h2>
                <QuestionPreview
                  content={task.question}
                  center={center}
                  imageBase={api + "/images/"}
                />
                <section>
                  <h3>پاسخ هنرجو</h3>
                  <p className="marking-prose">
                    {String(task.answer?.text ?? "") ||
                      "پاسخ متنی ثبت نشده است."}
                  </p>
                  <div className="stack">
                    {sheet.files
                      .filter((f) => f.questionId === selected)
                      .map((f) => (
                        <a key={f.id} href={api + "/files/" + f.id} download>
                          دریافت {f.name}
                        </a>
                      ))}
                  </div>
                </section>
                <details>
                  <summary>پاسخ نمونهٔ خصوصی</summary>
                  <p className="marking-prose">
                    {task.rubric.modelResponse || "پاسخ نمونه ثبت نشده است."}
                  </p>
                </details>
              </div>
              <form
                className="stack"
                aria-label="ارزیابی روبریک"
                onSubmit={save}
              >
                <fieldset
                  disabled={busy || uncertain || stale || sheet.reviewBlocked}
                  className="marking-fields"
                >
                  <legend>نمرهٔ معیارها</legend>
                  {task.rubric.criteria.map((c) => (
                    <div className="stack" key={c.id}>
                      <label htmlFor={"criterion-" + c.id}>
                        {c.title} — از {points(c.points100)}
                      </label>
                      {c.guide && (
                        <p id={"guide-" + c.id} className="marking-prose">
                          {c.guide}
                        </p>
                      )}
                      <input
                        id={"criterion-" + c.id}
                        name={c.id}
                        aria-describedby={c.guide ? "guide-" + c.id : undefined}
                        inputMode="decimal"
                        required
                        value={scores[c.id] ?? ""}
                        onChange={(e) => {
                          C({ ...scores, [c.id]: e.target.value });
                          edit();
                        }}
                      />
                    </div>
                  ))}
                  <label htmlFor="mark-feedback">
                    بازخورد قابل مشاهده در کارنامه
                  </label>
                  <textarea
                    id="mark-feedback"
                    name="feedback"
                    rows={5}
                    maxLength={5000}
                    value={feedback}
                    onChange={(e) => {
                      F(e.target.value);
                      edit();
                    }}
                  />
                  <label htmlFor="mark-reason">
                    دلیل ارزیابی یا اصلاح (الزامی)
                  </label>
                  <textarea
                    id="mark-reason"
                    name="reason"
                    rows={3}
                    maxLength={2000}
                    required
                    value={reason}
                    onChange={(e) => {
                      R(e.target.value);
                      Q(false);
                      M("");
                    }}
                  />
                </fieldset>
                <p>
                  صفر را صریح وارد کنید. معیار خالی به معنی ارزیابی‌نشده است.
                </p>
                <button
                  disabled={
                    busy ||
                    stale ||
                    Boolean(publication.current) ||
                    Boolean(reviewRequest.current) ||
                    sheet.reviewBlocked
                  }
                  type="submit"
                >
                  {pending.current ? "تلاش دوبارهٔ ارزیابی" : "ذخیرهٔ ارزیابی"}
                </button>
              </form>
            </section>
          )}
        </>
      )}
      {sheet.canGrade &&
        task &&
        sheet.marks.find((m) => m.questionId === selected)?.score100 !==
          null && (
          <section className="stack">
            <h2>بازبینی مستقل</h2>
            <p>
              برای ارجاع سؤال جاری، دلیل را در فرم ارزیابی بنویسید. نمرهٔ اولیه
              تا پایان بازبینی ثابت می‌ماند.
            </p>
            <button
              type="button"
              disabled={
                busy ||
                dirty ||
                stale ||
                sheet.reviewBlocked ||
                Boolean(pending.current) ||
                Boolean(publication.current) ||
                (uncertain && !reviewRequest.current) ||
                !reason.trim() ||
                Boolean(releaseReason.trim())
              }
              onClick={requestReview}
            >
              {reviewRequest.current
                ? "تلاش دوبارهٔ درخواست بازبینی"
                : "درخواست بازبینی مستقل"}
            </button>
          </section>
        )}
      {sheet.reviewBlocked && (
        <p>
          بازبینی حل‌نشده وجود دارد؛ ویرایش ارزیابی و انتشار نسخهٔ تازه متوقف
          است.
        </p>
      )}
      {sheet.publicationHeld && <p role="status">این پاسخ‌برگ بر اساس نسخهٔ کلید {sheet.keyVersion.toLocaleString("fa")} بازتصحیح شده است. نتیجهٔ تازه فقط با انتشار صریح منتشر می‌شود؛ کارنامهٔ قبلی معتبر می‌ماند.</p>}
      {sheet.publicationBlocked && !sheet.reviewBlocked && (
        <p>اعتراض باز وجود دارد؛ انتشار نسخهٔ تازه تا پاسخ‌گویی متوقف است.</p>
      )}
      {sheet.reviews.map((r) => (
        <p key={r.id}>
          بازبینی:{" "}
          {
            (
              {
                requested: "در انتظار ارزیاب دوم",
                conflict: "در انتظار حل اختلاف",
                confirmed: "تأیید نمرهٔ اولیه",
                resolved: "اختلاف حل شد",
              } as Record<string, string>
            )[r.state]
          }{" "}
          {reviewPermission && (
            <a
              href={`/workspace/${encodeURIComponent(center)}/reviewing/review/${r.id}`}
            >
              مشاهدهٔ بازبینی
            </a>
          )}
        </p>
      ))}
      <div data-no-print><PrintButton key={sheet.revision} label="چاپ نتیجهٔ ذخیره‌شدهٔ تصحیح" disabled={dirty||busy||uncertain||stale} /></div>
      <ReportTable value={sheet.preview} />
      {sheet.canPublish && (
        <section className="stack">
          <h2>انتشار کارنامه</h2>
          <p>
            سیاست انتشار:{" "}
            {sheet.resultMode === "manual"
              ? "دستی"
              : sheet.resultMode === "scheduled"
                ? "در زمان مشخص"
                : "پس از پایان همهٔ مهلت‌ها"}
            . انتشار به تکمیل همهٔ نمره‌ها نیاز دارد و زمان مجاز در سرور بررسی
            می‌شود.
          </p>
          <label htmlFor="release-reason">دلیل انتشار (الزامی)</label>
          <input
            id="release-reason"
            name="releaseReason"
            maxLength={2000}
            value={releaseReason}
            disabled={busy || Boolean(publication.current) || uncertain}
            onChange={(e) => {
              P(e.target.value);
              Q(false);
            }}
          />
          <label className="marking-confirm">
            <input
              type="checkbox"
              checked={confirmed}
              disabled={
                busy ||
                dirty ||
                Boolean(reason.trim()) ||
                Boolean(pending.current)
              }
              onChange={(e) => Q(e.target.checked)}
            />{" "}
            نمره‌ها را بررسی کردم و انتشار این نسخه را تأیید می‌کنم.
          </label>
          <button
            type="button"
            disabled={
              busy ||
              dirty ||
              Boolean(reason.trim()) ||
              Boolean(pending.current) ||
              stale ||
              !confirmed ||
              !releaseReason.trim() ||
              sheet.preview.pending > 0 ||
              sheet.publicationBlocked ||
              Boolean(reviewRequest.current)
            }
            onClick={publish}
          >
            {publication.current ? "تلاش دوبارهٔ انتشار" : "انتشار نسخهٔ کارنامه"}
          </button>
        </section>
      )}
      <details>
        <summary>بازخوانی ارزیابی</summary>
        {hasDraft && (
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
          disabled={busy || (hasDraft && !discard)}
          onClick={reload}
        >
          بازخوانی وضعیت ثبت‌شده
        </button>
      </details>
      {published && (
        <p>
          نسخهٔ منتشرشدهٔ اخیر: {published.version.toLocaleString("fa")}؛ نمرهٔ کل{" "}
          {points(published.score100)}.
        </p>
      )}
    </article>
  );
}
