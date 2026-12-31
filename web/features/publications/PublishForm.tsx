"use client";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { PersianDateField } from "../../components/forms/PersianDateField";
import { addDays } from "../../lib/persian-date";
import type { Pattern } from "../weekly/types";
import { date, type Preparation, type Context } from "./types";
import styles from "./plan-publication.module.css";
export function PublishForm({
  center,
  planId,
  revision,
  pattern,
  dirty,
}: {
  center: string;
  planId: string;
  revision: number;
  pattern: Pattern;
  dirty: boolean;
}) {
  const id = useId();
  const reasonControl = useRef<HTMLTextAreaElement>(null);
  const router = useRouter(),
    api = "/api/centers/" + encodeURIComponent(center),
    [context, C] = useState<Context | null>(null),
    [contextAttempt, RetryContext] = useState(0),
    [loadingContext, LoadingContext] = useState(true),
    [startsOn, S] = useState(""),
    [endsOn, E] = useState(""),
    [prepared, P] = useState<Preparation | null>(null),
    [busy, B] = useState(false),
    [publishing, Publishing] = useState(false),
    [error, X] = useState(""),
    [reason, R] = useState(""),
    [confirmed, F] = useState(false),
    request = useRef(""),
    generation = useRef(0);
  useEffect(() => {
    const abort = new AbortController();
    LoadingContext(true);
    X("");
    fetch(api + "/calendar-agenda/context", {
      cache: "no-store",
      signal: abort.signal,
    })
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw Error(d.message || "دریافت تاریخ مرکز ممکن نشد.");
        return d;
      })
      .then((d: Context) => {
        C(d);
        const nextDay = addDays(d.today, 1);
        const start =
          nextDay < pattern.startsOn
            ? pattern.startsOn
            : nextDay > pattern.endsOn && d.today <= pattern.endsOn
              ? pattern.endsOn
              : nextDay;
        S(start);
        E(
          addDays(start, 6) > pattern.endsOn
            ? pattern.endsOn
            : addDays(start, 6),
        );
      })
      .catch((e) => {
        if (!abort.signal.aborted) X(e.message);
      })
      .finally(() => {
        if (!abort.signal.aborted) LoadingContext(false);
      });
    return () => abort.abort();
  }, [api, pattern.startsOn, pattern.endsOn, contextAttempt]);
  useEffect(() => {
    P(null);
    F(false);
    generation.current++;
    request.current = "";
  }, [revision, dirty]);
  function dates(a: string, b: string) {
    S(a);
    E(b);
    P(null);
    F(false);
    request.current = "";
    generation.current++;
    X("");
  }
  async function prepare(e: FormEvent) {
    e.preventDefault();
    if (dirty || busy || !context) return;
    if (
      !startsOn ||
      !endsOn ||
      startsOn > endsOn ||
      startsOn < pattern.startsOn ||
      endsOn > pattern.endsOn ||
      startsOn < context.today
    ) {
      X(
        "بازهٔ انتشار را در محدودهٔ فعال طرح و به ترتیب آغاز و پایان انتخاب کنید.",
      );
      return;
    }
    B(true);
    X("");
    P(null);
    F(false);
    const current = ++generation.current;
    try {
      const r = await fetch(
          api + "/weekly-plans/" + planId + "/prepare-publication",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              expectedRevision: revision,
              startsOn,
              endsOn,
              page: 1,
            }),
          },
        ),
        d = await r.json();
      if (current !== generation.current) return;
      if (!r.ok) throw Error(d.message || "بررسی نهایی انجام نشد.");
      P(d);
      request.current = "";
    } catch (e) {
      if (current === generation.current)
        X(e instanceof Error ? e.message : "بررسی نهایی انجام نشد.");
    } finally {
      B(false);
    }
  }
  async function publish() {
    if (!prepared?.token || dirty || busy) return;
    if (!confirmed || !reason.trim()) {
      X("دلیل انتشار و تأیید رزرو منابع الزامی است.");
      reasonControl.current?.focus();
      return;
    }
    B(true);
    Publishing(true);
    X("");
    try {
      request.current ||= crypto.randomUUID();
      const r = await fetch(api + "/calendar-publications", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            requestId: request.current,
            token: prepared.token,
            reason,
          }),
        }),
        d = await r.json();
      if (!r.ok) {
        P(null);
        F(false);
        throw Error(d.message || "انتشار انجام نشد.");
      }
      router.push(
        "/workspace/" +
          encodeURIComponent(center) +
          "/calendar/publications/" +
          d.id,
      );
      router.refresh();
    } catch (e) {
      X(
        e instanceof Error
          ? e.message
          : "تأیید انتشار دریافت نشد؛ با همان درخواست دوباره اقدام کنید.",
      );
    } finally {
      B(false);
      Publishing(false);
    }
  }
  return (
    <section className={`publication-publish ${styles.panel}`}>
      <div className="weekly-section-heading">
        <div>
          <span className="weekly-eyebrow">رزرو قطعی منابع</span>
          <h2>بررسی نهایی و انتشار</h2>
        </div>
        <span className="weekly-badge">
          نسخهٔ طرح {revision.toLocaleString("fa")}
        </span>
      </div>
      <p>
        همهٔ جلسات بازه دوباره بررسی می‌شوند. انتشار، رزرو کلاس، فضا، دبیر و
        هنرجویان را یکجا ثبت می‌کند. در صورت تداخل، هیچ بخشی منتشر نمی‌شود.
      </p>
      {dirty && (
        <p className="weekly-warning">
          ابتدا تغییرات طرح را ذخیره و فرم جلسه را ببندید.
        </p>
      )}
      {loadingContext && (
        <p className={styles.status} role="status">
          در حال دریافت تاریخ و محدودهٔ مجاز انتشار…
        </p>
      )}
      {context && context.today > pattern.endsOn && (
        <p className={styles.status}>
          بازهٔ این طرح پایان یافته است. برای انتشار برنامهٔ جدید، طرحی با
          ساعت‌بندی فعال انتخاب کنید.
        </p>
      )}
      <form onSubmit={prepare} aria-label="بررسی نهایی انتشار">
        <fieldset
          disabled={busy || dirty || !context || context.today > pattern.endsOn}
        >
          <PersianDateField
            label="آغاز بازهٔ انتشار"
            value={startsOn}
            onChange={(v) => dates(v, endsOn)}
            min={
              context?.today && context.today > pattern.startsOn
                ? context.today
                : pattern.startsOn
            }
            max={pattern.endsOn}
          />
          <PersianDateField
            label="پایان بازهٔ انتشار"
            value={endsOn}
            onChange={(v) => dates(startsOn, v)}
            min={startsOn || pattern.startsOn}
            max={pattern.endsOn}
          />
          <button disabled={busy || dirty || !context}>
            {busy && !publishing ? "در حال بررسی…" : "بررسی نهایی همهٔ جلسات"}
          </button>
        </fieldset>
      </form>
      {error && (
        <div className={`weekly-error ${styles.feedback}`}>
          <p role="alert">{error}</p>
          {!context && !loadingContext && (
            <button
              type="button"
              className="secondary"
              onClick={() => RetryContext((attempt) => attempt + 1)}
            >
              تلاش دوباره برای دریافت تاریخ
            </button>
          )}
        </div>
      )}
      {prepared && !dirty && (
        <div className="publication-preparation">
          <div className="publication-counts">
            <span>{prepared.sessions.toLocaleString("fa")} جلسه</span>
            <span>{prepared.skipped.toLocaleString("fa")} نوبت تعطیل</span>
            <span>
              {prepared.teachingMinutes.toLocaleString("fa")} دقیقه تدریس
            </span>
          </div>
          {prepared.blockerCount > 0 ? (
            <>
              <h3 className={styles.issueHeading}>
                {prepared.blockerCount.toLocaleString("fa")} مانع؛ انتشار انجام
                نمی‌شود
              </h3>
              <ul>
                {prepared.issues.map((issue, i) => (
                  <li key={i}>
                    {issue.date && date(issue.date) + " · "}
                    {issue.title}: {issue.message}
                  </li>
                ))}
              </ul>
              {prepared.blockerCount > prepared.issues.length && (
                <p>
                  فقط {prepared.issues.length.toLocaleString("fa")} مانع نخست
                  نمایش داده شده است.
                </p>
              )}
            </>
          ) : (
            <>
              <p>
                در بررسی نهایی فعلی مانعی یافت نشد. مهلت تأیید:{" "}
                {context &&
                  new Date(prepared.expiresAt).toLocaleString("fa-IR", { timeZone: context.timezone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false })}
                . هنگام ثبت، اطلاعات دوباره کنترل می‌شوند.
              </p>
              <form
                className={styles.confirmation}
                aria-label="تأیید انتشار برنامه"
                onSubmit={(event) => {
                  event.preventDefault();
                  void publish();
                }}
              >
                <label htmlFor={id + "-reason"}>دلیل انتشار</label>
                <textarea
                  id={id + "-reason"}
                  ref={reasonControl}
                  required
                  value={reason}
                  maxLength={1500}
                  disabled={busy}
                  onChange={(e) => {
                    R(e.target.value);
                    X("");
                    request.current = "";
                  }}
                />
                <label className="weekly-checkbox">
                  <input
                    type="checkbox"
                    required
                    checked={confirmed}
                    disabled={busy}
                    onChange={(e) => F(e.target.checked)}
                  />
                  انتشار این بازه و رزرو منابع و نمایش آن برای دبیران و هنرجویان
                  را تأیید می‌کنم.
                </label>
                <button type="submit" disabled={busy || !prepared.token}>
                  {publishing ? "در حال ثبت…" : "رزرو و انتشار قطعی"}
                </button>
              </form>
            </>
          )}
        </div>
      )}
    </section>
  );
}
