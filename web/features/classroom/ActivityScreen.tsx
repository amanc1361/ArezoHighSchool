"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { PersianDateTimeField } from "../../components/forms/PersianDateTimeField";
import { LearnerResults } from "./Results";
import { Pagination } from "../attendance/Pagination";
import { ActivityForm } from "./ActivityForm";
import { FileLinks } from "./Files";
import { CommandStatus } from "./CommandStatus";
import { useCommand } from "./useCommand";
import {
  root,
  base,
  read,
  date,
  timeOf,
  score,
  stateTitle,
  type Detail,
  type Result,
  type Command,
} from "./types";
import styles from "./activity-screen.module.css";
export function ActivityScreen({
  center,
  course,
  id,
}: {
  center: string;
  course: string;
  id: string;
}) {
  const [d, D] = useState<Detail | null>(null),
    [busy, B] = useState(false),
    [error, E] = useState(""),
    [q, Q] = useState(""),
    [applied, A] = useState(""),
    [action, Action] = useState<
      "publish" | "cancel" | "delete" | "restore" | "extend" | null
    >(null),
    [reason, R] = useState(""),
    [confirm, C] = useState(false),
    [dirty, S] = useState(false),
    [formBusy, F] = useState(false),
    [extendedDue, Due] = useState("");
  const generation = useRef(0);
  const request = useRef<AbortController | null>(null);
  const lastRequest = useRef({ query: "", p: 1, ep: 1 });
  const command = useCommand(),
    api = root(center) + "/activities/" + id,
    href = base(center) + "/" + course;
  async function load(
    query = applied,
    p = d?.learners.page || 1,
    ep = d?.events.page || 1,
  ) {
    const n = ++generation.current;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    lastRequest.current = { query, p, ep };
    B(true);
    E("");
    try {
      const v = await read<Detail>(
        api +
          "?" +
          new URLSearchParams({
            q: query,
            page: String(p),
            eventsPage: String(ep),
          }),
        controller.signal,
      );
      if (n !== generation.current) return;
      if (v.activity.offeringId !== course)
        throw Error("فعالیت متعلق به این درس نیست.");
      D(v);
      Due(v.activity.dueAt);
      A(query);
      Action(null);
      C(false);
      R("");
    } catch (e) {
      if (n === generation.current && !controller.signal.aborted)
        E(e instanceof Error ? e.message : "خطا در دریافت فعالیت");
    } finally {
      if (n === generation.current) B(false);
    }
  }
  useEffect(() => {
    D(null);
    void load("", 1, 1);
    return () => {
      request.current?.abort();
      generation.current++;
    };
  }, [api, course]);
  const formState = useCallback((dirty: boolean, busy: boolean) => {
    S(dirty);
    F(busy);
  }, []);
  async function apply() {
    if (!d || !action || !confirm) return;
    const out = await command.send<Result>(
      root(center) + "/courses/" + course + "/activities/" + id,
      {
        requestId: crypto.randomUUID(),
        expectedRevision: d.activity.revision,
        action,
        reason,
        value: {
          title: "",
          body: "",
          kind: d.activity.kind,
          moduleIndex: d.activity.moduleIndex,
          opensAt: "",
          dueAt: action === "extend" ? extendedDue : "",
          maxScore: 1,
          weight: 1,
          allowLate: d.activity.allowLate,
          sessionId: "",
          fileIds: [],
        },
      } satisfies Command,
    );
    if (out) void load();
  }
  const locked = busy || command.busy || command.uncertain || dirty || formBusy;
  if (!d)
    return (
      <div className={`learning-page ${styles.activity}`}>
        {error ? (
          <p role="alert" className="learning-error">
            {error}
          </p>
        ) : (
          <div role="status" className={styles.loading}>
            <progress aria-label="دریافت فعالیت" />
            در حال دریافت فعالیت…
          </div>
        )}
        <button disabled={busy} onClick={() => void load()}>
          دریافت دوباره
        </button>
      </div>
    );
  const a = d.activity,
    canEdit = a.kind === "assignment" ? d.course.canAssign : d.course.canGrade;
  return (
    <div className={`learning-page ${styles.activity}`}>
      <section className="learning-course-heading">
        <div>
          <span className="learning-eyebrow">
            {d.course.title} · {d.course.classTitle}
          </span>
          <h2>{a.title}</h2>
          <p>
            {a.kind === "assignment" ? "تکلیف" : "ارزیابی کلاسی / عملی"}
            {a.moduleTitle ? " · " + a.moduleTitle : ""}
          </p>
        </div>
        <span className="learning-badge">{stateTitle(a.state)}</span>
      </section>
      {error && (
        <div role="alert" className="learning-error">
          {error}
          <button
            type="button"
            disabled={locked}
            onClick={() => {
              const r = lastRequest.current;
              void load(r.query, r.p, r.ep);
            }}
          >
            تلاش دوباره
          </button>
        </div>
      )}
      <CommandStatus
        {...command}
        onRetry={async () => {
          if (await command.retry<Result>()) void load();
        }}
      />
      {a.state === "draft" && d.course.staff && canEdit ? (
        <section className="learning-card">
          <h2>ویرایش پیش‌نویس</h2>
          <ActivityForm
            key={a.revision}
            center={center}
            course={d.course}
            activity={a}
            files={d.files}
            onSaved={() => void load()}
            onStateChange={formState}
          />
        </section>
      ) : (
        <section className="learning-card">
          <p className="learning-body-text">
            {a.body || "توضیحی ثبت نشده است."}
          </p>
          <dl className="learning-metrics">
            <div>
              <dt>آغاز دسترسی</dt>
              <dd>
                {date(a.opensAt.slice(0, 10))} · {timeOf(a.opensAt)}
              </dd>
            </div>
            <div>
              <dt>موعد</dt>
              <dd>
                {date(a.dueAt.slice(0, 10))} · {timeOf(a.dueAt)}
              </dd>
            </div>
            <div>
              <dt>سقف نمره / وزن</dt>
              <dd>
                {score(a.maxScore)} / {a.weight.toLocaleString("fa")}
              </dd>
            </div>
          </dl>
          <FileLinks center={center} files={d.files} />
          {a.state === "cancelled" && (
            <p className="learning-hint">
              فعالیت لغو شده است؛ تحویل یا ارزیابی تازه ثبت نمی‌شود و نتایج آن
              در میانگین فعال حساب نمی‌شوند.
            </p>
          )}
          {!d.course.staff && d.learners.items[0] && (
            <Link
              className="learning-link learning-primary"
              href={href + "/activities/" + id + "/work"}
            >
              تحویل‌های من و نتیجهٔ ارزیابی ←
            </Link>
          )}
        </section>
      )}
      {d.course.staff && canEdit && (
        <details className={`learning-card ${styles.management}`}>
          <summary>
            مدیریت فعالیت <span>تمدید، انتشار و تغییر وضعیت</span>
          </summary>
          <p>
            انتشار، فهرست هنرجویان و محتوای فعالیت را ثابت می‌کند. فعالیت
            منتشرشده با دلیل لغو می‌شود؛ پیش‌نویس حذف‌شده قابل بازیابی است.
          </p>
          <div className="learning-actions">
            {(a.state === "draft"
              ? ["publish", "delete"]
              : a.state === "published"
                ? ["extend", "cancel"]
                : a.state === "deleted"
                  ? ["restore"]
                  : []
            ).map((v) => (
              <button
                type="button"
                disabled={locked}
                key={v}
                onClick={() => {
                  Action(v as typeof action);
                  R("");
                  C(false);
                }}
              >
                {v === "publish"
                  ? "بررسی انتشار"
                  : v === "extend"
                    ? "تمدید موعد"
                    : v === "cancel"
                      ? "لغو فعالیت"
                      : v === "restore"
                        ? "بازیابی پیش‌نویس"
                        : "حذف پیش‌نویس"}
              </button>
            ))}
            <button type="button" disabled={locked} onClick={() => void load()}>
              بازخوانی فعالیت
            </button>
          </div>
          {action === "publish" && (
            <p className="learning-hint">
              پیش‌نمایش مخاطب: {a.students.toLocaleString("fa")} هنرجو در تاریخ
              آغاز. این فهرست هنگام ثبت دوباره بررسی می‌شود.
            </p>
          )}
          {action && (
            <form
              className="learning-confirm"
              onSubmit={(e) => {
                e.preventDefault();
                void apply();
              }}
            >
              <fieldset disabled={locked}>
                <legend>تأیید تغییر وضعیت فعالیت</legend>
                {action === "extend" && (
                  <>
                    <PersianDateTimeField
                      label="موعد جدید"
                      value={extendedDue}
                      onChange={Due}
                    />
                    <p className="learning-hint">
                      تمدید موعد، تحویل‌ها و نمرات را حذف نمی‌کند و تحویلِ پس از
                      نتیجهٔ منتشرشده را باز نمی‌کند.
                    </p>
                  </>
                )}
                <label>
                  دلیل عملیات (الزامی)
                  <textarea
                    required
                    aria-label="دلیل عملیات"
                    value={reason}
                    maxLength={1000}
                    onChange={(e) => R(e.target.value)}
                  />
                </label>
                <label className="learning-check">
                  <input
                    type="checkbox"
                    checked={confirm}
                    onChange={(e) => C(e.target.checked)}
                  />
                  اثر این عملیات را تأیید می‌کنم.
                </label>
                <div className="learning-actions">
                  <button
                    className="learning-primary"
                    disabled={!confirm || !reason.trim()}
                  >
                    تأیید{" "}
                    {action === "publish"
                      ? "انتشار"
                      : action === "extend"
                        ? "تمدید موعد"
                        : action === "cancel"
                          ? "لغو"
                          : action === "restore"
                            ? "بازیابی"
                            : "حذف"}
                  </button>
                  <button type="button" onClick={() => Action(null)}>
                    انصراف
                  </button>
                </div>
              </fieldset>
            </form>
          )}
        </details>
      )}
      {d.course.staff && a.state !== "draft" && a.state !== "deleted" && (
        <section className="learning-card review-section">
          <h2>بررسی تحویل‌ها</h2>
          <div className="review-progress" aria-live="polite">
            <div className="review-progress-head">
              <strong>{a.graded.toLocaleString("fa")} از {a.submitted.toLocaleString("fa")} تحویل بررسی شده</strong>
              <span>{Math.max(0, a.submitted - a.graded).toLocaleString("fa")} مانده</span>
            </div>
            <progress aria-label="پیشرفت بررسی تحویل‌ها" value={a.graded} max={a.submitted || 1} />
          </div>
          {(d.course.canGrade || d.course.canRelease) && a.state === "published" && <Link className="learning-link learning-primary" href={href + "?tab=register&registerMode=grades&activity=" + id}>شروع بررسی و ثبت نمره</Link>}
          <p>
            {a.students.toLocaleString("fa")} مخاطب ثابت ·{" "}
            {a.submitted.toLocaleString("fa")} تحویل ·{" "}
            {a.released.toLocaleString("fa")} نتیجهٔ منتشرشده
          </p>
          <search>
            <form
              aria-label="جست‌وجوی تحویل‌ها"
              className="learning-search"
              onSubmit={(e) => {
                e.preventDefault();
                if (!locked) void load(q, 1, 1);
              }}
            >
              <label>
                جست‌وجوی هنرجو
                <input
                  type="search"
                  name="q"
                  disabled={locked}
                  value={q}
                  maxLength={100}
                  onChange={(e) => Q(e.target.value)}
                />
              </label>
              <button disabled={locked}>جست‌وجو</button>
            </form>
          </search>
          {busy ? (
            <div className={styles.loading} role="status">
              <progress aria-label="دریافت تحویل‌ها" />
              در حال دریافت تحویل‌ها…
            </div>
          ) : (
            <>
              <LearnerResults
                items={d.learners.items}
                workRoot={href + "/activities/" + id + "/work?account="}
              />
              {!d.learners.items.length && (
                <p className="learning-empty">
                  هنرجویی برای این جست‌وجو پیدا نشد.
                </p>
              )}
              <Pagination
                page={d.learners.page}
                total={d.learners.total}
                size={d.learners.pageSize}
                disabled={locked}
                label="صفحه‌بندی هنرجویان فعالیت"
                onChange={(p) => void load(applied, p)}
              />
            </>
          )}
        </section>
      )}
      {d.course.staff && (
        <details className={`learning-card ${styles.history}`}>
          <summary>
            سابقهٔ فعالیت{" "}
            <span>{d.events.total.toLocaleString("fa")} رویداد</span>
          </summary>
          {!d.events.items.length && <p>هنوز رویدادی ثبت نشده است.</p>}
          {d.events.items.map((e) => (
            <article className="learning-event" key={e.id}>
              <strong>
                {{
                  save: "ذخیرهٔ پیش‌نویس",
                  publish: "انتشار فعالیت",
                  cancel: "لغو فعالیت",
                  delete: "بایگانی پیش‌نویس",
                  restore: "بازیابی پیش‌نویس",
                  extend: "تمدید موعد",
                  submit: "تحویل هنرجو",
                  grade: "ثبت پیش‌نویس ارزیابی",
                  release: "انتشار نتیجه",
                }[e.action] || e.action}{" "}
                · {e.actor}
              </strong>
              <p>{e.reason}</p>
              <time>
                {new Date(e.createdAt).toLocaleString("fa-IR", { timeZone: a.timezone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false })}
              </time>
            </article>
          ))}
          <Pagination
            page={d.events.page}
            total={d.events.total}
            size={d.events.pageSize}
            disabled={locked}
            label="صفحه‌بندی سابقهٔ فعالیت"
            onChange={(p) => void load(applied, d.learners.page, p)}
          />
        </details>
      )}
    </div>
  );
}
