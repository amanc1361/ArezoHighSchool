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
import type { Context, Page, PublishedSession } from "./types";
import styles from "./agenda.module.css";

export function Agenda({ center }: { center: string }) {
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
        const response = await fetch(
          api +
            "?" +
            new URLSearchParams({
              startsOn: from,
              endsOn: to,
              page: String(page),
            }),
          { cache: "no-store", signal: controller.signal },
        );
        const value = await response.json();
        if (current !== generation.current) return;
        if (!response.ok)
          throw Error(
            value.message || "دریافت برنامه ممکن نشد. دوباره تلاش کنید.",
          );
        setData(value);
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
        const to = addDays(value.today, 30);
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
    <section className={`publication-agenda ${styles.agenda}`}>
      <div className={styles.filters}>
        <form onSubmit={submit} aria-label="بازهٔ برنامهٔ منتشرشدهٔ من">
          <fieldset disabled={!context}>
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
        <div
          className={styles.shortcuts}
          role="group"
          aria-label="انتخاب سریع بازهٔ برنامه"
        >
          {[
            { days: 1, title: "امروز" },
            { days: 7, title: "۷ روز" },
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
          <span>تاریخ‌ها بر اساس زمان مرکز هستند.</span>
        </div>
      </div>
      <div className={styles.results} aria-busy={busy || initializing}>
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
            <div className={styles.heading}>
              <h2>جلسات برنامهٔ من</h2>
              <span>
                {data.total.toLocaleString("fa")} جلسه در بازه ·{" "}
                {data.items.length.toLocaleString("fa")} مورد در این صفحه
              </span>
            </div>
            {data.items.length ? (
              <SessionCards items={data.items} />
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
