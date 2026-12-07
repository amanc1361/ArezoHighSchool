"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { PersianDateField } from "../../components/forms/PersianDateField";
import { addDays } from "../../lib/persian-date";
import { SessionCards } from "./SessionCards";
import type { Context, Page, PublishedSession } from "./types";
export function Agenda({ center }: { center: string }) {
  const api = "/api/centers/" + encodeURIComponent(center) + "/calendar-agenda",
    [context, C] = useState<Context | null>(null),
    [start, S] = useState(""),
    [end, E] = useState(""),
    [data, D] = useState<Page<PublishedSession> | null>(null),
    [busy, B] = useState(false),
    [error, X] = useState(""),
    generation = useRef(0);
  async function load(a: string, b: string, page = 1) {
    const current = ++generation.current;
    B(true);
    X("");
    try {
      const r = await fetch(
          api +
            "?" +
            new URLSearchParams({ startsOn: a, endsOn: b, page: String(page) }),
          { cache: "no-store" },
        ),
        v = await r.json();
      if (current !== generation.current) return;
      if (!r.ok) throw Error(v.message || "دریافت برنامه ممکن نشد.");
      D(v);
    } catch (e) {
      if (current === generation.current)
        X(e instanceof Error ? e.message : "دریافت برنامه ممکن نشد.");
    } finally {
      if (current === generation.current) B(false);
    }
  }
  useEffect(() => {
    const abort = new AbortController();
    fetch(api + "/context", { signal: abort.signal, cache: "no-store" })
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw Error(d.message || "دریافت تاریخ مرکز ممکن نشد.");
        return d;
      })
      .then((d: Context) => {
        C(d);
        S(d.today);
        const to = addDays(d.today, 30);
        E(to);
        void load(d.today, to);
      })
      .catch((e) => {
        if (!abort.signal.aborted) X(e.message);
      });
    return () => {
      abort.abort();
      generation.current++;
    };
  }, [api]);
  function submit(e: FormEvent) {
    e.preventDefault();
    void load(start, end);
  }
  return (
    <section className="publication-agenda">
      <form onSubmit={submit} aria-label="بازهٔ برنامهٔ منتشرشدهٔ من">
        <fieldset disabled={busy || !context}>
          <PersianDateField
            label="از تاریخ برنامهٔ من"
            value={start}
            onChange={(v) => {
              S(v);
              D(null);
              generation.current++;
            }}
          />
          <PersianDateField
            label="تا تاریخ برنامهٔ من"
            value={end}
            onChange={(v) => {
              E(v);
              D(null);
              generation.current++;
            }}
          />
          <button disabled={busy || !context}>
            {busy ? "در حال دریافت…" : "نمایش برنامهٔ من"}
          </button>
        </fieldset>
      </form>
      {error && (
        <p className="weekly-error" role="alert">
          {error}
        </p>
      )}
      {data && (
        <>
          <p>{data.total.toLocaleString("fa")} جلسه در بازهٔ انتخاب‌شده</p>
          {data.items.length ? (
            <SessionCards items={data.items} />
          ) : (
            <div className="weekly-empty">
              در این بازه جلسهٔ منتشرشده‌ای برای حساب شما وجود ندارد.
            </div>
          )}
          <nav className="weekly-pagination" aria-label="صفحه‌بندی برنامهٔ من">
            <button
              type="button"
              className="secondary"
              disabled={busy || data.page <= 1}
              onClick={() => void load(start, end, data.page - 1)}
            >
              قبلی
            </button>
            <span>صفحهٔ {data.page.toLocaleString("fa")}</span>
            <button
              type="button"
              className="secondary"
              disabled={busy || data.page * data.pageSize >= data.total}
              onClick={() => void load(start, end, data.page + 1)}
            >
              بعدی
            </button>
          </nav>
        </>
      )}
    </section>
  );
}
