"use client";
import { useEffect, useState } from "react";
import { Pagination } from "../attendance/Pagination";
import { useUnsavedChanges } from "./useUnsavedChanges";
import { Files, FileLinks } from "./Files";
import { CommandStatus } from "./CommandStatus";
import { useCommand } from "./useCommand";
import {
  root,
  read,
  score,
  number,
  type Work,
  type File,
  type Result,
  type SubmitCommand,
  type ReviewCommand,
} from "./types";
export function WorkScreen({
  center,
  course,
  id,
  account,
}: {
  center: string;
  course: string;
  id: string;
  account: string;
}) {
  const [d, D] = useState<Work | null>(null),
    [busy, B] = useState(false),
    [error, E] = useState(""),
    [body, Body] = useState(""),
    [files, F] = useState<File[]>([]),
    [grade, G] = useState(""),
    [status, S] = useState<"scored" | "exempt">("scored"),
    [feedback, Feedback] = useState(""),
    [reason, R] = useState(""),
    [confirm, C] = useState(false),
    [notice, N] = useState(""),
    [uploadBusy, UB] = useState(false),
    [dirty, Dirty] = useState(false);
  const cmd = useCommand(),
    api = root(center) + "/activities/" + id;
  useUnsavedChanges(dirty, E);
  async function load(p = 1, rp = 1) {
    B(true);
    E("");
    try {
      const v = await read<Work>(
        api +
          "/work?" +
          new URLSearchParams({
            account,
            page: String(p),
            reviewsPage: String(rp),
          }),
      );
      if (v.activity.offeringId !== course)
        throw Error("فعالیت متعلق به این درس نیست.");
      D(v);
      Dirty(false);
      Body(v.submissions.items[0]?.body || "");
      F(v.submissions.items[0]?.files || []);
      const review = v.learner.review;
      const current = review?.submissionVersion === v.learner.submissionVersion;
      G(current && review ? String(review.score / 100) : "");
      S(current && review ? review.status : "scored");
      Feedback(current && review ? review.feedback : "");
      R("");
      C(false);
    } catch (e) {
      E(e instanceof Error ? e.message : "خطا در دریافت تحویل");
    } finally {
      B(false);
    }
  }
  useEffect(() => {
    D(null);
    void load();
  }, [api, account]);
  async function submitted() {
    if (!d || !confirm) return;
    const value: SubmitCommand = {
      requestId: crypto.randomUUID(),
      expectedVersion: d.learner.submissionVersion,
      body,
      fileIds: files.map((f) => f.id),
    };
    if (await cmd.send<Result>(api + "/submit", value)) {
      N("تحویل شما با نسخهٔ جدید ثبت شد.");
      void load();
    }
  }
  async function review(action: "grade" | "release") {
    if (!d || !confirm) return;
    const current = d.learner.review;
    let value = number(grade);
    if (
      action === "grade" &&
      status === "scored" &&
      (!Number.isFinite(value) ||
        grade.trim() === "" ||
        value < 0 ||
        value > d.activity.maxScore / 100 ||
        Math.abs(value * 100 - Math.round(value * 100)) > 1e-6)
    ) {
      E(
        "نمره را صریحاً بین صفر و سقف همین فعالیت با حداکثر دو رقم اعشار وارد کنید.",
      );
      return;
    }
    if (action === "release") value = (current?.score || 0) / 100;
    const body: ReviewCommand = {
      requestId: crypto.randomUUID(),
      expectedRevision: current?.revision || 0,
      submissionVersion: d.learner.submissionVersion,
      action,
      status: action === "release" ? current?.status || "scored" : status,
      score:
        status === "exempt" && action === "grade" ? 0 : Math.round(value * 100),
      feedback: action === "release" ? current?.feedback || "" : feedback,
      reason,
    };
    if (
      await cmd.send<Result>(
        api + "/review?account=" + d.learner.accountId,
        body,
      )
    ) {
      N(
        action === "grade"
          ? "پیش‌نویس ارزیابی ذخیره شد؛ هنوز برای هنرجو منتشر نشده است."
          : "نمره و بازخورد برای هنرجو منتشر شد.",
      );
      void load();
    }
  }
  const locked = busy || cmd.busy || cmd.uncertain || uploadBusy;
  if (!d)
    return (
      <div className="learning-page">
        {error ? (
          <p className="learning-error" role="alert">
            {error}
          </p>
        ) : (
          <p>در حال دریافت تحویل و ارزیابی…</p>
        )}
        <button disabled={busy} onClick={() => void load()}>
          دریافت دوباره
        </button>
      </div>
    );
  const published = d.learner.publishedReview,
    current = d.learner.review,
    canRelease =
      !!current &&
      !current.releasedAt &&
      current.submissionVersion === d.learner.submissionVersion;
  return (
    <div className="learning-page">
      <section className="learning-course-heading">
        <div>
          <span className="learning-eyebrow">
            {d.course.title} · {d.activity.moduleTitle || d.course.classTitle}
          </span>
          <h2>{d.activity.title}</h2>
          <p>{d.learner.name}</p>
        </div>
        <div>
          <span className="learning-badge">
            {d.learner.submissionVersion
              ? `تحویل نسخهٔ ${d.learner.submissionVersion.toLocaleString("fa")}`
              : "بدون تحویل"}
          </span>
          <p>سقف نمره: {score(d.activity.maxScore)}</p>
        </div>
      </section>
      <button
        type="button"
        className="learning-refresh"
        disabled={locked}
        onClick={() => {
          Dirty(false);
          void load();
        }}
      >
        صرف‌نظر و بازخوانی وضعیت
      </button>
      {error && (
        <p className="learning-error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="learning-notice" role="status">
          {notice}
        </p>
      )}
      <CommandStatus
        {...cmd}
        onRetry={async () => {
          if (await cmd.retry<Result>()) {
            N("نتیجهٔ ثبت تأیید شد.");
            void load();
          }
        }}
      />
      <section className="learning-card">
        <h2>نتیجهٔ منتشرشده</h2>
        {published ? (
          <>
            <strong className="learning-score">
              {published.status === "exempt"
                ? "معاف"
                : `${score(published.score)} از ${score(d.activity.maxScore)}`}
            </strong>
            <p className="learning-body-text">
              {published.feedback || "بازخورد متنی ثبت نشده است."}
            </p>
            <small>
              انتشار{" "}
              {new Date(published.releasedAt).toLocaleString("fa-IR", {
                timeZone: d.activity.timezone,
              })}{" "}
              · نسخهٔ ارزیابی {published.revision.toLocaleString("fa")}
            </small>
          </>
        ) : (
          <p>هنوز نتیجه‌ای منتشر نشده است؛ این وضعیت نمرهٔ صفر نیست.</p>
        )}
      </section>
      {!d.course.staff && d.activity.kind === "assignment" && (
        <section className="learning-card">
          <h2>
            {d.learner.submissionVersion ? "تحویل اصلاحی" : "تحویل تکلیف"}
          </h2>
          <p>
            هر تحویل یک نسخهٔ جدا نگه می‌دارد. پس از انتشار نتیجه، تحویل جدید
            بسته می‌شود.
          </p>
          {d.activity.canSubmit ? (
            <form
              className="learning-form"
              onSubmit={(e) => {
                e.preventDefault();
                void submitted();
              }}
            >
              <fieldset disabled={locked}>
                <label>
                  متن تحویل
                  <textarea
                    rows={6}
                    maxLength={12000}
                    aria-label="متن تحویل"
                    value={body}
                    onChange={(e) => {
                      Body(e.target.value);
                      Dirty(true);
                      C(false);
                    }}
                  />
                </label>
                <Files
                  onBusyChange={UB}
                  center={center}
                  id={id}
                  files={files}
                  onChange={(f) => {
                    F(f);
                    Dirty(true);
                    C(false);
                  }}
                  disabled={locked}
                />
                <label className="learning-check">
                  <input
                    type="checkbox"
                    checked={confirm}
                    onChange={(e) => C(e.target.checked)}
                  />
                  تحویل این نسخه را تأیید می‌کنم.
                </label>
                <button
                  className="learning-primary"
                  disabled={!confirm || (!body.trim() && !files.length)}
                >
                  ثبت تحویل
                </button>
              </fieldset>
            </form>
          ) : (
            <p className="learning-hint">
              تحویل در حال حاضر مجاز نیست؛ موعد، وضعیت فعالیت یا نتیجهٔ منتشرشده
              را بررسی کنید.
            </p>
          )}
        </section>
      )}
      <section className="learning-card">
        <h2>نسخه‌های تحویل</h2>
        {!d.submissions.items.length && <p>هنوز تحویلی ثبت نشده است.</p>}
        {d.submissions.items.map((s) => (
          <article className="learning-submission" key={s.version}>
            <header>
              <strong>نسخهٔ {s.version.toLocaleString("fa")}</strong>
              <span className="learning-badge">
                {s.late ? "تحویل دیرهنگام" : "تحویل در موعد"}
              </span>
            </header>
            <time>
              {new Date(s.submittedAt).toLocaleString("fa-IR", {
                timeZone: d.activity.timezone,
              })}
            </time>
            <p className="learning-body-text">{s.body}</p>
            <FileLinks center={center} files={s.files} />
          </article>
        ))}
        <Pagination
          page={d.submissions.page}
          total={d.submissions.total}
          size={d.submissions.pageSize}
          disabled={locked}
          label="صفحه‌بندی تحویل‌ها"
          onChange={(p) => void load(p, d.reviews.page)}
        />
      </section>
      {d.course.staff && d.activity.state === "published" && (
        <section className="learning-card">
          <h2>ارزیابی دبیر</h2>
          <p>
            پیش‌نویس ارزیابی خصوصی است. انتشار نتیجه به تأیید جدا نیاز دارد؛
            نتیجهٔ منتشرشدهٔ قبلی تا انتشار اصلاحیه محفوظ می‌ماند.
          </p>
          {current &&
            current.submissionVersion !== d.learner.submissionVersion && (
              <p className="learning-hint">
                آخرین پیش‌نویس مربوط به تحویل قبلی است؛ نسخهٔ جدید را بررسی و
                ارزیابی تازه ثبت کنید.
              </p>
            )}
          <form
            className="learning-form"
            onSubmit={(e) => {
              e.preventDefault();
              void review("grade");
            }}
          >
            <fieldset disabled={locked}>
              {d.course.canGrade && (
                <>
                  <div className="learning-form-grid">
                    <label>
                      وضعیت ارزیابی
                      <select
                        aria-label="وضعیت ارزیابی"
                        value={status}
                        onChange={(e) => {
                          S(e.target.value as typeof status);
                          Dirty(true);
                          C(false);
                        }}
                      >
                        <option value="scored">نمرهٔ مشخص</option>
                        <option value="exempt">معاف از ارزیابی</option>
                      </select>
                    </label>
                    <label>
                      نمره از {score(d.activity.maxScore)}
                      <input
                        aria-label="نمرهٔ ارزیابی"
                        inputMode="decimal"
                        required={status === "scored"}
                        disabled={status === "exempt"}
                        value={grade}
                        onChange={(e) => {
                          G(e.target.value);
                          Dirty(true);
                          C(false);
                        }}
                      />
                    </label>
                  </div>
                  <label>
                    بازخورد دبیر
                    <textarea
                      rows={4}
                      maxLength={4000}
                      aria-label="بازخورد دبیر"
                      value={feedback}
                      onChange={(e) => {
                        Feedback(e.target.value);
                        Dirty(true);
                        C(false);
                      }}
                    />
                  </label>
                </>
              )}
              <label>
                دلیل ثبت، اصلاح یا انتشار
                <textarea
                  required={!!current}
                  maxLength={1000}
                  aria-label="دلیل ثبت، اصلاح یا انتشار"
                  value={reason}
                  onChange={(e) => R(e.target.value)}
                />
              </label>
              <label className="learning-check">
                <input
                  type="checkbox"
                  checked={confirm}
                  onChange={(e) => C(e.target.checked)}
                />
                عملیات انتخاب‌شده برای همین هنرجو را تأیید می‌کنم.
              </label>
              <div className="learning-actions">
                {d.course.canGrade && (
                  <button className="learning-primary" disabled={!confirm}>
                    ذخیرهٔ پیش‌نویس ارزیابی
                  </button>
                )}
                {d.course.canRelease && (
                  <button
                    type="button"
                    disabled={!confirm || !reason.trim() || !canRelease}
                    onClick={() => void review("release")}
                  >
                    انتشار نمره و بازخورد
                  </button>
                )}
              </div>
            </fieldset>
          </form>
        </section>
      )}
      <section className="learning-card">
        <h2>{d.course.staff ? "سابقهٔ ارزیابی" : "نسخه‌های منتشرشدهٔ نتیجه"}</h2>
        {d.reviews.items.map((r) => (
          <article className="learning-event" key={r.revision}>
            <strong>
              ارزیابی نسخهٔ {r.revision.toLocaleString("fa")} ·{" "}
              {r.status === "exempt" ? "معاف" : score(r.score)}
            </strong>
            <p>
              {r.releasedAt ? "منتشرشده" : "پیش‌نویس خصوصی"} · مربوط به تحویل{" "}
              {r.submissionVersion.toLocaleString("fa")}
            </p>
            <p className="learning-body-text">{r.feedback}</p>
            <time>
              {new Date(r.createdAt).toLocaleString("fa-IR", {
                timeZone: d.activity.timezone,
              })}
            </time>
          </article>
        ))}
        {!d.reviews.items.length && <p>نسخه‌ای برای نمایش وجود ندارد.</p>}
        <Pagination
          page={d.reviews.page}
          total={d.reviews.total}
          size={d.reviews.pageSize}
          disabled={locked}
          label="صفحه‌بندی ارزیابی‌ها"
          onChange={(p) => void load(d.submissions.page, p)}
        />
      </section>
    </div>
  );
}
