"use client";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { Pagination } from "../../components/navigation/Pagination";
import { PersianDateField } from "../../components/forms/PersianDateField";
import { addDays } from "../../lib/persian-date";
import { SessionCards } from "./SessionCards";
import { readPages } from "../workspace/read-pages";
import { date } from "./types";
import type { Context, Page, PublishedSession } from "./types";
import styles from "./agenda.module.css";

export function Agenda({ center, canAttend = false }: { center: string; canAttend?: boolean }) {
  const api = "/api/centers/" + encodeURIComponent(center) + "/calendar-agenda";
  const [context, setContext] = useState<Context | null>(null);
  const [contextAttempt, retryContext] = useState(0);
  const [initializing, setInitializing] = useState(true);
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [data, setData] = useState<Page<PublishedSession> | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);
  const generation = useRef(0);
  const requestedPage = useRef(1);

  const load = useCallback(
    async (from: string, to: string, page = 1) => {
      request.current?.abort();
      const current = ++generation.current;
      setError("");
      setData(null);
      if (!from || !to || from > to) {
        setBusy(false);
        setError("بازهٔ تاریخ را کامل و به ترتیب آغاز و پایان وارد کنید.");
        return;
      }
      const controller = new AbortController();
      request.current = controller;
      requestedPage.current = page;
      setBusy(true);
      try {
        const query = new URLSearchParams({ startsOn: from, endsOn: to, page: String(page) });
        if (to <= addDays(from, 6)) {
          const items = await readPages<PublishedSession>(api + "?" + query, controller.signal);
          if (current !== generation.current) return;
          items.sort((a, b) => a.date.localeCompare(b.date) || a.startMinute - b.startMinute);
          setData({ items, page: 1, total: items.length, pageSize: Math.max(1, items.length) });
        } else {
          const response = await fetch(api + "?" + query, { cache: "no-store", signal: controller.signal });
          const value = await response.json();
          if (current !== generation.current) return;
          if (!response.ok) throw Error(value.message || "دریافت برنامه ممکن نشد. دوباره تلاش کنید.");
          setData(value);
        }
      } catch (failure) {
        if (!controller.signal.aborted && current === generation.current) {
          setError(
            failure instanceof TypeError || failure instanceof SyntaxError
              ? "ارتباط با سامانه برقرار نشد. دوباره تلاش کنید."
              : failure instanceof Error
                ? failure.message
                : "دریافت برنامه ممکن نشد.",
          );
        }
      } finally {
        if (current === generation.current) setBusy(false);
      }
    },
    [api],
  );

  useEffect(() => {
    const controller = new AbortController();
    setInitializing(true);
    setBusy(false);
    setContext(null);
    setError("");
    setData(null);
    fetch(api + "/context", { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const value = await response.json();
        if (!response.ok)
          throw Error(value.message || "دریافت تاریخ مرکز ممکن نشد.");
        return value as Context;
      })
      .then((value) => {
        if (controller.signal.aborted) return;
        setContext(value);
        setStart(value.today);
        const to = addDays(value.today, window.matchMedia("(max-width: 750px)").matches ? 0 : 6);
        setEnd(to);
        void load(value.today, to);
      })
      .catch((failure) => {
        if (!controller.signal.aborted)
          setError(
            failure instanceof TypeError || failure instanceof SyntaxError
              ? "دریافت تاریخ مرکز ممکن نشد. دوباره تلاش کنید."
              : failure instanceof Error
                ? failure.message
                : "دریافت تاریخ مرکز ممکن نشد.",
          );
      })
      .finally(() => {
        if (!controller.signal.aborted) setInitializing(false);
      });
    return () => {
      controller.abort();
      request.current?.abort();
      generation.current++;
    };
  }, [api, contextAttempt, load]);

  function range(from: string, to: string) {
    request.current?.abort();
    generation.current++;
    setStart(from);
    setEnd(to);
    setData(null);
    setError("");
    setBusy(false);
  }
  function step(direction: number) {
    if (!start || !end || end < start) return;
    const days = 1 + (Date.parse(end) - Date.parse(start)) / 86400000;
    const from = addDays(start, direction * days), to = addDays(end, direction * days);
    range(from, to); void load(from, to);
  }
  function quick(days: number) {
    if (!context) return;
    const to = addDays(context.today, days - 1);
    range(context.today, to);
    void load(context.today, to);
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    void load(start, end);
  }

  return (
    <section className={`publication-agenda m2-agenda ${styles.agenda}`}>
      <div className={`${styles.filters} m2-agenda-filters`}>
        <div
          className={`${styles.shortcuts} m2-agenda-shortcuts`}
          role="group"
          aria-label="انتخاب سریع بازهٔ برنامه"
        >
          {[
            { days: 1, title: "امروز" },
            { days: 7, title: "هفت روز" },
            { days: 30, title: "۳۰ روز" },
          ].map((option) => (
            <button
              key={option.days}
              type="button"
              disabled={!context}
              aria-pressed={
                !!context &&
                start === context.today &&
                end === addDays(context.today, option.days - 1)
              }
              onClick={() => quick(option.days)}
            >
              {option.title}
            </button>
          ))}
          <button type="button" className="m2-agenda-step" disabled={!context || busy || !start || !end || end < start} onClick={() => step(-1)}>بازهٔ قبل</button>
          <button type="button" className="m2-agenda-step" disabled={!context || busy || !start || !end || end < start} onClick={() => step(1)}>بازهٔ بعد</button>
          <span>تاریخ‌ها بر اساس زمان مرکز هستند.</span>
        </div>
        {context && <div className="m2-week-strip" role="group" aria-label="روزهای هفته">
          {Array.from({ length: 6 }, (_, i) => {
            const day = addDays(context.today, i);
            const label = new Intl.DateTimeFormat("fa-IR", { weekday: "long", timeZone: "UTC" }).format(new Date(day + "T12:00:00Z"));
            const num = new Intl.DateTimeFormat("fa-IR", { day: "numeric", timeZone: "UTC" }).format(new Date(day + "T12:00:00Z"));
            return <button key={day} type="button" aria-pressed={start === day && end === day} aria-label={label + " " + date(day)}
              onClick={() => { range(day, day); void load(day, day); }}>
              <small>{label}</small><b>{num}</b>
            </button>;
          })}
        </div>}
        <details className={`${styles.customRange} m2-agenda-range`}>
          <summary><span className="m2-range-label">فیلتر بازه</span><span className="m2-desktop-label">بازهٔ دلخواه</span></summary>
        <form onSubmit={submit} aria-label="بازهٔ برنامهٔ منتشرشدهٔ من">
          <fieldset disabled={!context}>
            <button type="button" className="m2-sheet-close" aria-label="بستن فیلتر" onClick={(e) => { const d = e.currentTarget.closest("details"); if (d) d.open = false; }}>×</button>
            <PersianDateField
              label="از تاریخ برنامهٔ من"
              value={start}
              onChange={(value) => range(value, end)}
            />
            <PersianDateField
              label="تا تاریخ برنامهٔ من"
              value={end}
              min={start || undefined}
              onChange={(value) => range(start, value)}
            />
            <button disabled={busy || !context}>
              {busy ? "در حال دریافت…" : "نمایش برنامهٔ من"}
            </button>
          </fieldset>
        </form>
        </details>
      </div>
      <div className={`${styles.results} m2-agenda-results`} aria-busy={busy || initializing}>
        {(busy || initializing) && (
          <div className={styles.message}>
            <progress
              aria-label={
                initializing ? "دریافت تاریخ مرکز" : "دریافت جلسات برنامه"
              }
            />
            <p>
              {initializing
                ? "در حال دریافت تاریخ مرکز…"
                : "در حال دریافت جلسات این بازه…"}
            </p>
          </div>
        )}
        {error && (
          <div className={styles.message}>
            <p role="alert">{error}</p>
            <button
              type="button"
              className="secondary"
              onClick={() =>
                context
                  ? void load(start, end, requestedPage.current)
                  : retryContext((attempt) => attempt + 1)
              }
            >
              تلاش دوباره
            </button>
          </div>
        )}
        {!busy && !initializing && !error && !data && context && (
          <p className={styles.hint}>
            بازه تغییر کرده است؛ برای دریافت جلسات، «نمایش برنامهٔ من» را بزنید.
          </p>
        )}
        {data && (
          <>
            <div className={`${styles.heading} m2-agenda-heading`}>
              <h2>جلسات برنامهٔ من</h2>
              <span>
                {data.total.toLocaleString("fa")} جلسه در بازه ·{" "}
                {data.items.length.toLocaleString("fa")} مورد در این صفحه
              </span>
            </div>
            {data.items.length ? (
              end <= addDays(start, 6) && start !== end ? <div className={`${styles.week} m2-agenda-week`} aria-label="نمای هفتگی برنامه">
                {Array.from({ length: 7 }, (_, i) => addDays(start, i)).filter((day) => day <= end).map((day) => <section key={day} className={`${styles.day} m2-agenda-day`}>
                  <h3>{new Date(day + "T12:00:00Z").toLocaleDateString("fa-IR", { weekday: "long", timeZone: "UTC" })} · {date(day)}</h3>
                  <button type="button" className={styles.openDay} onClick={() => {
                    range(day, day);
                    void load(day, day);
                  }}>نمای روزانهٔ {date(day)}</button>
                  <SessionCards items={data.items.filter((item) => item.date === day)} attendanceRoot={canAttend ? `/workspace/${encodeURIComponent(center)}/attendance/` : undefined} />
                </section>)}
              </div> : <SessionCards items={data.items} attendanceRoot={canAttend ? `/workspace/${encodeURIComponent(center)}/attendance/` : undefined} />
            ) : (
              <div className={styles.message}>
                <h3>در این بازه جلسه‌ای برای شما منتشر نشده است</h3>
                <p>
                  بازهٔ دیگری انتخاب کنید. این صفحه فقط برنامهٔ قطعیِ مرتبط با حساب
                  شما را نشان می‌دهد.
                </p>
              </div>
            )}
            <Pagination
              page={data.page}
              total={data.total}
              size={data.pageSize}
              onChange={(page) => void load(start, end, page)}
              disabled={busy}
              label="صفحه‌بندی برنامهٔ من"
            />
          </>
        )}
      </div>
    </section>
  );
}
