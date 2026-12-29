"use client";
import Link from "next/link";
import { ExamSteps } from "../exam-flow/Steps";
import { useCallback, useEffect, useRef, useState } from "react";
import type { components } from "../identity/schema";
import { useUnsavedChanges } from "../classroom/useUnsavedChanges";
import { AnswerFields, type Answer } from "./AnswerFields";
import { date } from "./Lobby";
type S = components["schemas"];
function hasAnswer(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  if (typeof value === "string") return value.trim().length > 0;
  if (typeof value === "boolean" || typeof value === "number") return true;
  if (Array.isArray(value)) return value.some(hasAnswer);
  return typeof value === "object" && Object.values(value).some(hasAnswer);
}
type Draft = {
  answer: Answer;
  questionId: string;
  revision: number;
  pending?: S["AttemptCommand"];
};
export function Screen({
  center,
  initial,
}: {
  center: string;
  initial: S["AttemptView"];
}) {
  const [view, V] = useState(initial),
    [draft, D] = useState<Answer>(
      (initial.answers[initial.questions[initial.position].id] ??
        null) as Answer,
    ),
    [dirty, H] = useState(false),
    [busy, B] = useState(false),
    [message, M] = useState(""),
    [conflict, C] = useState(false),
    [lost, L] = useState(false),
    [confirm, F] = useState(false),
    [discard, G] = useState(false),
    [waiting, W] = useState(false),
    [flagged, setFlagged] = useState<string[]>([]),
    [reviewing, setReviewing] = useState(false),
    [finalizing, setFinalizing] = useState(false),
    [seconds, N] = useState(
      Math.max(
        0,
        Math.ceil(
          (Date.parse(initial.dueAt) - Date.parse(initial.serverNow)) / 1000,
        ),
      ),
    );
  const key = "arezo-attempt:" + initial.id,
    api = `/api/centers/${encodeURIComponent(center)}/attempts/${initial.id}`,
    pending = useRef<S["AttemptCommand"] | null>(null),
    heading = useRef<HTMLHeadingElement>(null),
    clock = useRef({ server: Date.parse(initial.serverNow), local: 0 }),
    expiredSync = useRef(false),
    inFlight = useRef(false),
    submission = useRef<{revision:number}|null>(null);
  const q = view.questions[view.position];
  const answered = view.questions.filter((question) => hasAnswer(view.answers[question.id])).length;
  const unanswered = view.questions.length - answered;
  const announce = useCallback((text: string) => M(text), []);
  useUnsavedChanges((dirty || waiting || finalizing) && !lost, announce);
  function remember(
    answer: Answer,
    command: S["AttemptCommand"] | null = null,
  ) {
    try {
      sessionStorage.setItem(
        key,
        JSON.stringify({
          answer,
          questionId: q.id,
          revision: view.revision,
          ...(command ? { pending: command } : {}),
        } satisfies Draft),
      );
    } catch {
      M(
        "مرورگر نتوانست نسخهٔ موقت را نگه دارد. پیش از خروج پاسخ را ذخیره کنید.",
      );
    }
  }
  function accept(next: S["AttemptView"]) {
    V(next);
    D((next.answers[next.questions[next.position].id] ?? null) as Answer);
    H(false);
    W(false);
    setFinalizing(false);
    submission.current=null;
    C(false);
    F(false);
    G(false);
    pending.current = null;
    clock.current = {
      server: Date.parse(next.serverNow),
      local: performance.now(),
    };
    N(
      Math.max(
        0,
        Math.ceil((Date.parse(next.dueAt) - Date.parse(next.serverNow)) / 1000),
      ),
    );
    try {
      sessionStorage.removeItem(key);
    } catch {}
  }
  useEffect(() => {
    clock.current.local = performance.now();
    if (initial.receipt) {
      try {
        sessionStorage.removeItem(key);
      } catch {}
      return;
    }
    try {
      const raw = sessionStorage.getItem(key);
      if (!raw) return;
      const local: Draft = JSON.parse(raw);
      if (!local || !initial.questions.some((q) => q.id === local.questionId))
        return;
      const position = initial.questions.findIndex(
        (q) => q.id === local.questionId,
      );
      V({ ...initial, position });
      D(local.answer);
      H(true);
      if (local.revision !== initial.revision && !local.pending) {
        C(true);
        M(
          "پاسخ موقت بازیابی شد، اما پاسخ‌برگ در سرور تغییر کرده است. پیش از ادامه وضعیت ثبت‌شده را بررسی کنید.",
        );
      } else {
        pending.current = local.pending ?? null;
        W(Boolean(local.pending));
        M(
          "پاسخ موقت این پنجره بازیابی شد؛ برای ثبت در سرور، ذخیره یا تلاش دوباره را بزنید.",
        );
      }
    } catch {
      M("بازیابی نسخهٔ موقت ممکن نشد. پاسخ‌های ثبت‌شده از سرور دریافت شدند.");
    }
    // The initial authenticated snapshot is the recovery boundary for this attempt.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  useEffect(() => {
    heading.current?.focus();
  }, [view.position, reviewing, Boolean(view.receipt)]);
  useEffect(() => {
    document.querySelector('.exam-grid [aria-current="step"]')?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [view.position]);
  async function request(url: string, init?: RequestInit) {
    const r = await fetch(url, { cache: "no-store", signal:AbortSignal.timeout(30000), ...init });
    if (!r.ok) {
      if ([401, 403, 404].includes(r.status)) L(true);
      if (r.status === 409) C(true);
      const error = Error((await r.json()).message) as Error & {
        status: number;
      };
      error.status = r.status;
      throw error;
    }
    return r;
  }
  async function refreshReceipt() {
    try {
      const next: S["AttemptView"] = await (await request(api)).json();
      if (next.receipt) {
        accept(next);
        M(
          "زمان پاسخ‌گویی پایان یافت. فقط پاسخ‌های ثبت‌شده در سرور تحویل شدند.",
        );
      } else {
        clock.current = {
          server: Date.parse(next.serverNow),
          local: performance.now(),
        };
        expiredSync.current = false;
      }
    } catch (e) {
      M(
        (e as Error).message ||
          "دریافت رسید ممکن نشد. پس از برقراری ارتباط دوباره تلاش کنید.",
      );
    }
  }
  useEffect(() => {
    if (view.receipt) return;
    const tick = () => {
      const left = Math.max(
        0,
        Math.ceil(
          (Date.parse(view.dueAt) -
            clock.current.server -
            (performance.now() - clock.current.local)) /
            1000,
        ),
      );
      N(left);
      if (left === 0 && !expiredSync.current && !inFlight.current) {
        expiredSync.current = true;
        void refreshReceipt();
      }
    };
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
    // Reconciliation at expiry does not write any unsaved browser answer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view.dueAt, Boolean(view.receipt)]);
  function change(a: Answer) {
    D(a);
    H(true);
    F(false);
    remember(a);
    M("");
  }
  async function save(nextPosition?: number) {
    if (inFlight.current || conflict || view.receipt || finalizing) return false;
    inFlight.current = true;
    B(true);
    M("");
    const cmd = pending.current ?? {
      requestId: crypto.randomUUID(),
      expectedRevision: view.revision,
      questionId: q.id,
      answer: draft,
      nextPosition,
    };
    pending.current = cmd;
    W(true);
    remember(draft, cmd);
    try {
      const next: S["AttemptView"] = await (
        await request(api, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(cmd),
        })
      ).json();
      accept(next);
      M(next.receipt ? "پاسخ‌برگ تحویل شده است." : "پاسخ ذخیره شد.");
      return true;
    } catch (e) {
      const status = (e as Error & { status?: number }).status;
      if (status === 422) {
        pending.current = null;
        W(false);
        remember(draft);
      }
      M(
        (e as Error).message ||
          "تأیید ذخیره دریافت نشد؛ برای ارسال دوبارهٔ همین پاسخ تلاش دوباره را بزنید.",
      );
      if (status === 410) await refreshReceipt();
      return false;
    } finally {
      B(false);
      inFlight.current = false;
    }
  }
  async function reload() {
    if (inFlight.current) return;
    inFlight.current = true;
    B(true);
    try {
      const next: S["AttemptView"] = await (await request(api)).json();
      accept(next);
      M("وضعیت ثبت‌شده از سرور بازخوانی شد.");
    } catch (e) {
      M((e as Error).message || "بازخوانی ممکن نشد؛ پاسخ موقت حفظ شد.");
    } finally {
      B(false);
      inFlight.current = false;
    }
  }
  async function prepareReview() {
    if (busy || waiting || conflict || finalizing || seconds === 0) return;
    if (dirty && !await save()) return;
    setReviewing(true);
    F(false);
  }
  async function submit() {
    if (inFlight.current || dirty || waiting || !confirm) return;
    inFlight.current = true;
    B(true);
    setFinalizing(true);
    submission.current ??= { revision: view.revision };
    try {
      const next: S["AttemptView"] = await (
        await request(api + "/submit", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(submission.current),
        })
      ).json();
      accept(next);
    } catch (e) {
      const status=(e as Error & {status?:number}).status;
      if(status && status<500 && status!==408){setFinalizing(false);submission.current=null;}
      M(
        (e as Error).message ||
          "تأیید تحویل دریافت نشد. دوباره تلاش کنید؛ رسید تکراری ساخته نمی‌شود.",
      );
    } finally {
      B(false);
      inFlight.current = false;
    }
  }
  async function upload(file: File, requestId: string) {
    if (inFlight.current) return false;
    inFlight.current = true;
    B(true);
    M("");
    try {
      const body = new FormData();
      body.set("file", file);
      const f: S["AttemptFile"] = await (
        await request(api + `/files/${q.id}?requestId=${requestId}`, {
          method: "POST",
          headers: { "X-Arezo-Request": "candidate" },
          body,
        })
      ).json();
      V((v) => ({
        ...v,
        files: v.files.some((old) => old.id === f.id)
          ? v.files
          : [...v.files, f],
      }));
      const ids = draft?.fileIds ?? [];
      if (
        ids.length < (q.body as S["QuestionWrittenBody"]).maxFiles &&
        !ids.includes(f.id)
      )
        change({ text: draft?.text ?? "", fileIds: [...ids, f.id] });
      M("فایل بارگذاری شد. پاسخ را ذخیره کنید تا پیوست آن ثبت شود.");
      return true;
    } catch (e) {
      M(
        (e as Error).message ||
          "بارگذاری تأیید نشد. فایل انتخاب‌شده را دوباره بارگذاری کنید.",
      );
      return false;
    } finally {
      B(false);
      inFlight.current = false;
    }
  }
  if (lost)
    return (
      <article className="candidate-card">
        <h1>دسترسی پاسخ‌برگ قطع شد</h1>
        <p role="alert">{message}</p>
        <p>
          برای ادامه دوباره وارد مرکز شوید. پاسخ تأییدنشده در همین پنجره نگه
          داشته شده است.
        </p>
        <Link href={`/login/${encodeURIComponent(center)}`}>ورود دوباره</Link>
      </article>
    );
  const root = `/workspace/${encodeURIComponent(center)}`;
  if (view.receipt)
    return (
      <article className="candidate-card candidate-receipt">
        <div className="receipt-title">
          <ExamSteps steps={["آمادگی", "پاسخ به سؤال‌ها", "تحویل آزمون"]} current={2}/><h1 ref={heading} tabIndex={-1}>آزمون شما تحویل شد</h1>
          <h2>{view.title}</h2>
          <p>
            {view.receipt.reason === "timeout"
              ? "مهلت پاسخ‌گویی پایان یافت و پاسخ‌های ثبت‌شده نهایی شدند."
              : "پاسخ‌برگ شما با موفقیت تحویل شد."}
          </p>
        </div>
        <dl className="candidate-facts">
          <div>
            <dt>تلاش</dt>
            <dd>{view.number.toLocaleString("fa")}</dd>
          </div>
          <div>
            <dt>زمان تحویل</dt>
            <dd>{date(view.receipt.submittedAt)}</dd>
          </div>
          <div>
            <dt>پاسخ ذخیره‌شده</dt>
            <dd>
              {answered.toLocaleString("fa")} از{" "}
              {view.questions.length.toLocaleString("fa")}
            </dd>
          </div>
        </dl>
        <div className="receipt-reference">
          <p>شناسهٔ رسید</p>
          <code dir="ltr">{view.receipt.id}</code>
          <details>
            <summary>اثر انگشت پاسخ‌برگ تحویل‌شده</summary>
            <code>{view.receipt.digest}</code>
          </details>
        </div>
        {!!view.sources?.length && <section className="attempt-sources"><h2>منبع طراحی سؤال‌ها</h2><p>منبع بر اساس نسخهٔ ثابت همین آزمون نمایش داده می‌شود.</p><ol>{view.questions.map((question,index)=>{const source=view.sources.find((s)=>s.questionId===question.id);return source?<li key={question.id}><strong>سؤال {(index+1).toLocaleString("fa")}</strong><p>{source.source || source.referenceSource}</p>{source.source&&source.referenceSource&&source.source!==source.referenceSource&&<small>منبع مرجع مشترک: {source.referenceSource}</small>}</li>:null})}</ol></section>}
        <div>
          <p>نتیجه پس از تکمیل تصحیح و انتشار اعلام می‌شود.</p>
          <div className="receipt-links">
            <Link href={`${root}/attempts/${view.id}/result`}>
              مشاهدهٔ کارنامه
            </Link>
            <Link href={`${root}/exams/${view.examId}/participate`}>
              بازگشت به آزمون
            </Link>
          </div>
        </div>
      </article>
    );
  const section = view.sections?.find((s) => s.questions.includes(q.id));
  const disabled = busy || waiting || conflict || finalizing || seconds === 0;
  const toggleFlag = () => setFlagged((old) => old.includes(q.id) ? old.filter((id) => id !== q.id) : [...old, q.id]);
  return (
    <article className="candidate-card candidate-active exam-hybrid">
      <aside className="exam-side">
      <header className="candidate-exam-header">
        <div><h1>{view.title}</h1><p>{answered.toLocaleString("fa")} از {view.questions.length.toLocaleString("fa")} سؤال دارای پاسخ ثبت‌شده</p></div>
        <div className="candidate-timer" data-urgent={seconds<=300 || undefined}><span>زمان باقی‌مانده</span><strong role="timer" aria-live="off"><bdi>{Math.floor(seconds/60).toLocaleString("fa")}:{String(seconds%60).padStart(2,"0").replace(/\d/g,(d)=>"۰۱۲۳۴۵۶۷۸۹"[Number(d)])}</bdi></strong></div>
        <progress aria-label="پیشرفت پاسخ‌گویی" value={answered} max={view.questions.length} />
      </header>
      <div className="exam-chips" aria-label="وضعیت آزمون">
        <span className="exam-chip exam-chip-now">سؤال {(view.position+1).toLocaleString("fa")} از {view.questions.length.toLocaleString("fa")}</span>
        <span className="exam-chip exam-chip-done">{answered.toLocaleString("fa")} پاسخ داده شده</span>
        <span className="exam-chip exam-chip-flag">{flagged.length.toLocaleString("fa")} نشان‌دار</span>
      </div>
      {view.backtracking && (
        <nav aria-label="انتخاب سؤال" className="candidate-overview exam-grid">
          {view.questions.map((question, i) => (
            <button type="button" aria-current={i === view.position ? "step" : undefined} key={question.id}
              data-answered={hasAnswer(view.answers[question.id])} data-flagged={flagged.includes(question.id) || undefined}
              aria-label={`سؤال ${(i + 1).toLocaleString("fa")}، ${hasAnswer(view.answers[question.id]) ? "دارای پاسخ ثبت‌شده" : "بدون پاسخ ثبت‌شده"}${i === view.position ? "، سؤال فعلی" : ""}${flagged.includes(question.id) ? "، برای مرور" : ""}`}
              disabled={disabled}
              onClick={async() => {if(await save(i))setReviewing(false)}}>
              {(i + 1).toLocaleString("fa")}
            </button>
          ))}
        </nav>
      )}
      <ul className="exam-legend" aria-hidden="true">
        <li><i data-kind="answered" />پاسخ داده شده</li>
        <li><i data-kind="current" />سؤال فعلی</li>
        <li><i data-kind="flagged" />نشان‌دار برای بازبینی</li>
        <li><i data-kind="empty" />بدون پاسخ</li>
      </ul>
      <button type="button" className="exam-submit" disabled={disabled} onClick={()=>void prepareReview()}>بررسی و تحویل آزمون</button>
      </aside>
      <div className="exam-main">
      <p className="visually-hidden" role="status">{seconds<=300?(seconds>0?"کمتر از پنج دقیقه برای پاسخ‌گویی باقی مانده است.":"زمان پاسخ‌گویی پایان یافته است."):""}</p>
      <ExamSteps steps={["پاسخ به سؤال‌ها", "بررسی و تحویل"]} current={reviewing?1:0}/>
      {message && <p className="exam-flow-note" role="status">{message}</p>}
      <p className="candidate-save-state" role="status" aria-live="polite">
        {busy ? "در حال ثبت…" : finalizing ? "نتیجهٔ تحویل مشخص نیست؛ همان تحویل را پیگیری کنید یا وضعیت را بازخوانی کنید." : conflict ? "پاسخ‌برگ تغییر کرده است؛ وضعیت ثبت‌شده را بازخوانی کنید." : waiting ? "ذخیره تأیید نشده است؛ «پیگیری ذخیره» را بزنید." : dirty ? "پاسخ فعلی ذخیره نشده است؛ با رفتن به سؤال بعد ذخیره می‌شود." : hasAnswer(view.answers[q.id]) ? "پاسخ این سؤال ذخیره شده است." : "پاسخی برای این سؤال ثبت نشده است."}
      </p>
      <div hidden={reviewing} className="candidate-question-stage">
      {!view.backtracking && (
        <p>
          بازگشت به سؤال قبلی مجاز نیست. با رفتن به سؤال بعد، پاسخ فعلی ذخیره و
          قفل می‌شود.
        </p>
      )}
      <h2 tabIndex={-1} ref={reviewing?undefined:heading}>
        سؤال {(view.position + 1).toLocaleString("fa")} از{" "}
        {view.questions.length.toLocaleString("fa")} ·{" "}
        {(q.points100 / 100).toLocaleString("fa")} نمره
      </h2>
      {section && (
        <div>
          <h3>{section.title}</h3>
          <p className="candidate-prose">{section.instructions}</p>
        </div>
      )}
      <form
        aria-label="ثبت پاسخ سؤال"
        onSubmit={(e) => {
          e.preventDefault();
          if (waiting) void save();
          else if (view.position < view.questions.length-1) void save(view.position+1);
          else void prepareReview();
        }}
      >
        <AnswerFields
          key={q.id}
          q={q}
          answer={draft}
          change={change}
          busy={busy || waiting || conflict || finalizing || seconds === 0}
          files={view.files.filter((f) => f.questionId === q.id)}
          upload={upload}
          center={center}
          imageBase={api + "/images/"}
          fileBase={api + "/files/"}
        />
        <div className="candidate-actions exam-actionbar">
          {view.backtracking && view.position > 0 ? (
            <button type="button" className="exam-flow-secondary exam-prev" disabled={disabled} onClick={() => save(view.position - 1)}>سؤال قبلی</button>
          ) : <span className="exam-prev" aria-hidden="true" />}
          {view.backtracking && (
            <button type="button" className="exam-flow-secondary candidate-flag" aria-pressed={flagged.includes(q.id)} onClick={toggleFlag}>
              {flagged.includes(q.id) ? "نشان‌دار شد" : "نشان‌دار کن"}
            </button>
          )}
          <button type="submit" className="exam-next" disabled={busy || conflict || finalizing || seconds === 0}>
            {busy ? "در حال ذخیره…" : waiting ? "پیگیری ذخیره" : view.position < view.questions.length-1 ? "ذخیره و سؤال بعدی" : "ذخیره و بررسی نهایی"}
          </button>
        </div>
        <button type="button" className="exam-flow-secondary exam-save-only" disabled={disabled} onClick={()=>void save()}>فقط ذخیرهٔ پاسخ</button>
      </form>
      </div>
      <details className="exam-flow-details" open={conflict||finalizing||seconds===0 ? true : undefined}>
        <summary>دریافت وضعیت ذخیره‌شده و رفع مشکل ارتباط</summary>
        {(dirty || waiting || finalizing) && (
          <label>
            <input
              type="checkbox"
              checked={discard}
              onChange={(e) => G(e.target.checked)}
            />{" "}
            از پاسخ تأییدنشدهٔ این پنجره صرف‌نظر می‌کنم.
          </label>
        )}
        <button
          type="button"
          disabled={busy || ((dirty || waiting || finalizing) && !discard)}
          onClick={reload}
        >
          بازخوانی وضعیت ثبت‌شده
        </button>
      </details>
      <section className="stack candidate-final-review" hidden={!reviewing}>
        <h2 tabIndex={-1} ref={reviewing?heading:undefined}>بررسی و تحویل آزمون</h2>
        <p><strong>{answered.toLocaleString("fa")}</strong> سؤال دارای پاسخ ثبت‌شده از {view.questions.length.toLocaleString("fa")} سؤال</p>
        <p>{unanswered > 0 ? `${unanswered.toLocaleString("fa")} سؤال بدون پاسخ ثبت‌شده باقی مانده است.` : "برای همهٔ سؤال‌ها پاسخ ثبت شده است."} ثبت پاسخ به معنای کامل یا درست بودن آن نیست.</p>
        <p>
          پس از تحویل، پاسخ‌ها قابل ویرایش نیستند. پیش از تحویل پاسخ تأییدنشده
          را ذخیره کنید.
        </p>
        <label>
          <input
            type="checkbox"
            checked={confirm}
            disabled={dirty || waiting || busy || finalizing}
            onChange={(e) => F(e.target.checked)}
          />{" "}
          پاسخ‌های ذخیره‌شده را بررسی کردم و آزمون را تحویل می‌دهم.
        </label>
        <button
          type="button"
          disabled={dirty || waiting || busy || conflict || !confirm}
          onClick={submit}
        >
          {busy ? "در حال تحویل…" : finalizing ? "پیگیری تحویل آزمون" : "تأیید و تحویل نهایی"}
        </button>
        <button type="button" className="exam-flow-secondary" disabled={busy||finalizing} onClick={()=>{setReviewing(false);F(false)}}>بازگشت به سؤال‌ها</button>
      </section>
      </div>
    </article>
  );
}
