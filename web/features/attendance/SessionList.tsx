"use client";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { PersianDateField } from "../../components/forms/PersianDateField";
import { addDays } from "../../lib/persian-date";
import {
  api,
  read,
  date,
  clock,
  outcomeTitle,
  type Context,
  type SessionPage,
} from "./types";
import { Pagination } from "./Pagination";
export function SessionList({ center }: { center: string }) {
  const [start, S] = useState(""),
    [end, E] = useState(""),
    [q, Q] = useState(""),
    [data, D] = useState<SessionPage | null>(null),
    [busy, B] = useState(false),
    [error, X] = useState("");
  const generation = useRef(0);
  const root = api(center);
  async function load(a: string, b: string, query: string, p = 1) {
    const n = ++generation.current;
    B(true);
    X("");
    try {
      const d = await read<SessionPage>(
        root +
          "?" +
          new URLSearchParams({
            startsOn: a,
            endsOn: b,
            q: query,
            page: String(p),
          }),
      );
      if (n === generation.current) D(d);
    } catch (e) {
      if (n === generation.current)
        X(e instanceof Error ? e.message : "خطا در دریافت جلسات");
    } finally {
      if (n === generation.current) B(false);
    }
  }
  useEffect(() => {
    const abort = new AbortController();
    read<Context>(root + "/context", abort.signal)
      .then((c) => {
        const a = addDays(c.today, -7),
          b = addDays(c.today, 7);
        S(a);
        E(b);
        void load(a, b, "");
      })
      .catch((e) => {
        if (!abort.signal.aborted) X(e.message);
      });
    return () => {
      abort.abort();
      generation.current++;
    };
  }, [root]);
  function submit(e: FormEvent) {
    e.preventDefault();
    void load(start, end, q);
  }
  function clear() {
    D(null);
    generation.current++;
    B(false);
  }
  return (
    <div className="attendance-page">
      <form
        className="attendance-filters"
        onSubmit={submit}
        aria-label="جست‌وجوی جلسات حضور و غیاب"
      >
        <PersianDateField
          label="از تاریخ جلسه"
          value={start}
          onChange={(v) => {
            S(v);
            clear();
          }}
        />
        <PersianDateField
          label="تا تاریخ جلسه"
          value={end}
          onChange={(v) => {
            E(v);
            clear();
          }}
        />
        <label>
          جست‌وجوی درس یا کلاس
          <input
            value={q}
            maxLength={100}
            onChange={(e) => {
              Q(e.target.value);
              clear();
            }}
            placeholder="نام درس یا کلاس"
          />
        </label>
        <button
          className="attendance-primary"
          disabled={busy || !start || !end}
        >
          نمایش جلسات
        </button>
      </form>
      <p className="attendance-hint">
        فقط جلسات قطعی در این دفتر نمایش داده می‌شوند. ثبت پس از شروع و
        نهایی‌سازی پس از پایان جلسه ممکن است.
      </p>
      {error && (
        <p role="alert" className="attendance-error">
          {error}
        </p>
      )}
      {busy && <p role="status">در حال دریافت جلسات…</p>}
      {data && (
        <>
          <p>{data.total.toLocaleString("fa")} جلسه در محدودهٔ دسترسی شما</p>
          <div className="attendance-session-list">
            {data.items.map((s) => (
              <article key={s.id}>
                <div className="attendance-session-date">
                  <strong>{date(s.date)}</strong>
                  <bdi>
                    {clock(s.startMinute)}–{clock(s.endMinute)}
                  </bdi>
                </div>
                <div className="attendance-session-title">
                  <h2>{s.title}</h2>
                  <p>
                    {s.classTitle} · {s.teachers.join("، ")}
                  </p>
                </div>
                <div className="attendance-session-summary">
                  <span className="attendance-badge">{outcomeTitle(s)}</span>
                  <small>
                    {s.marked.toLocaleString("fa")} از{" "}
                    {s.students.toLocaleString("fa")} هنرجو ثبت شده
                  </small>
                </div>
                <Link
                  className="attendance-link"
                  href={`/workspace/${encodeURIComponent(center)}/attendance/${s.id}`}
                >
                  دفتر جلسه ←
                </Link>
              </article>
            ))}
          </div>
          {!data.items.length && (
            <div className="attendance-empty">
              <h2>جلسه‌ای در این بازه پیدا نشد</h2>
              <p>
                بازه یا جست‌وجو را تغییر دهید. پیش‌نویس برنامه تا زمان انتشار
                وارد دفتر نمی‌شود.
              </p>
            </div>
          )}
          <Pagination
            page={data.page}
            total={data.total}
            size={data.pageSize}
            disabled={busy}
            label="صفحه‌بندی جلسات"
            onChange={(p) => void load(start, end, q, p)}
          />
        </>
      )}
    </div>
  );
}
