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
import styles from "./session-list.module.css";
export function SessionList({ center }: { center: string }) {
  const [start, S] = useState(""),
    [end, E] = useState(""),
    [q, Q] = useState(""),
    [data, D] = useState<SessionPage | null>(null),
    [busy, B] = useState(false),
    [error, X] = useState("");
  const generation = useRef(0);
  const request = useRef<AbortController | null>(null);
  const [contextReady, setContextReady] = useState(false);
  const [today, setToday] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [range, setRange] = useState("امروز");
  const [statusFilter, setStatusFilter] = useState<"all" | "unmarked" | "done">("all");
  const root = api(center);
  async function load(a: string, b: string, query: string, p = 1) {
    const n = ++generation.current;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    B(true);
    X("");
    D(null);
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
        controller.signal,
      );
      if (n === generation.current) D(d);
    } catch (e) {
      if (n === generation.current && !controller.signal.aborted)
        X(e instanceof Error ? e.message : "خطا در دریافت جلسات");
    } finally {
      if (n === generation.current) B(false);
    }
  }
  useEffect(() => {
    const abort = new AbortController();
    setContextReady(false);
    B(true);
    X("");
    read<Context>(root + "/context", abort.signal)
      .then((c) => {
        const a = c.today, b = c.today;
        setToday(c.today);
        S(a);
        E(b);
        setContextReady(true);
        void load(a, b, "");
      })
      .catch((e) => {
        if (!abort.signal.aborted) {
          X(e.message);
          B(false);
        }
      });
    return () => {
      abort.abort();
      request.current?.abort();
      generation.current++;
    };
  }, [root, attempt]);
  function submit(e: FormEvent) {
    e.preventDefault();
    void load(start, end, q);
  }
  function clear() {
    D(null);
    generation.current++;
    request.current?.abort();
    B(false);
    X("");
  }
  return (
    <div className={`attendance-page m2-attendance-list ${styles.directory}`}>
      <div className="attendance-actions" role="group" aria-label="بازهٔ سریع جلسات">
        {[["امروز", 0, 0], ["فردا", 1, 1], ["هفت روز آینده", 0, 6]].map(([label, from, to]) => <button type="button" key={label} aria-pressed={range === label} disabled={!today || busy} onClick={() => { setRange(String(label));
          const a = addDays(today, Number(from)), b = addDays(today, Number(to));
          S(a); E(b); Q(""); void load(a, b, "");
        }}>{label}</button>)}
      </div>
      <div className="m2-attendance-searchrow">
        <input type="search" value={q} maxLength={100} aria-label="جستجوی درس یا کلاس" placeholder="جستجوی درس یا کلاس"
          onChange={(e) => { Q(e.target.value); }}
          onKeyDown={(e) => { if (e.key === "Enter") void load(start, end, q); }} />
      </div>
      <details className="attendance-filter-details m2-filter-details"><summary><span className="m2-filter-label">فیلتر جلسات</span><span className="m2-desktop-label">بازهٔ دیگر و جست‌وجو</span></summary>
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
          min={start || undefined}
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
        <div className="attendance-status-chips" role="group" aria-label="وضعیت ثبت حضور">
          <button type="button" aria-pressed={statusFilter === "all"} onClick={() => setStatusFilter("all")}>همهٔ جلسات</button>
          <button type="button" aria-pressed={statusFilter === "unmarked"} onClick={() => setStatusFilter("unmarked")}>ثبت‌نشده</button>
          <button type="button" aria-pressed={statusFilter === "done"} onClick={() => setStatusFilter("done")}>ثبت‌شده</button>
        </div>
        <button
          className="attendance-primary"
          disabled={busy || !contextReady || !start || !end || end < start}
        >
          نمایش جلسات
        </button>
        <button type="button" className="m2-sheet-close" aria-label="بستن فیلتر" onClick={(e) => { const d = e.currentTarget.closest("details"); if (d) d.open = false; }}>×</button>
        <button type="button" className="m2-filter-clear" onClick={() => { setStatusFilter("all"); Q(""); if (today) { S(today); E(today); setRange("امروز"); void load(today, today, ""); } }}>پاک کردن</button>
      </form>
      <p className={`${styles.hint} m2-hint`}>
        فقط جلسات قطعی در این دفتر نمایش داده می‌شوند. ثبت پس از شروع و
        نهایی‌سازی پس از پایان جلسه ممکن است.
      </p>
      </details>
      {error && (
        <div role="alert" className="attendance-error">
          {error}
          <button
            type="button"
            onClick={() =>
              contextReady ? void load(start, end, q) : setAttempt((v) => v + 1)
            }
          >
            تلاش دوباره
          </button>
        </div>
      )}
      {busy && (
        <div role="status" className={styles.loading}>
          <progress aria-label="دریافت جلسات" />
          در حال دریافت جلسات…
        </div>
      )}
      {!data && !busy && !error && contextReady && (
        <p className={`${styles.hint} m2-hint`}>
          برای مشاهدهٔ نتیجهٔ فیلترها، «نمایش جلسات» را بزنید.
        </p>
      )}
      {data && (
        <>
          <div className={`${styles.resultHeading} m2-result-heading`}>
            <h2>{range === "امروز" ? "جلسه‌های امروز" : "جلسه‌ها"}</h2>
            <span>
              {data.total.toLocaleString("fa")} جلسه در محدودهٔ دسترسی شما
            </span>
          </div>
          <ul className={`${styles.sessions} m2-session-rows`} aria-label="جلسات حضور و غیاب">
            {data.items.filter((s) => statusFilter === "all" || (statusFilter === "done" ? s.marked >= s.students : s.marked < s.students)).map((s) => (
              <li key={s.id} className={`${styles.row} m2-session-row`}>
                <div className="attendance-session-title">
                  <h2>{s.title}</h2>
                  <p>
                    {s.classTitle} · {date(s.date)} · <bdi>{clock(s.startMinute)}–{clock(s.endMinute)}</bdi>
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
                  aria-label={`دفتر جلسهٔ ${s.title}، ${s.classTitle}، ${date(s.date)}، ${clock(s.startMinute)}`}
                  href={`/workspace/${encodeURIComponent(center)}/attendance/${s.id}`}
                >
                  {s.registerState === "finalized" ? "مشاهدهٔ دفتر" : "ثبت حضور"}
                </Link>
              </li>
            ))}
          </ul>
          {!data.items.filter((s) => statusFilter === "all" || (statusFilter === "done" ? s.marked >= s.students : s.marked < s.students)).length && (
            <div className="attendance-empty">
              <h2>جلسه‌ای در این بازه پیدا نشد</h2>
              <button type="button" onClick={() => { setStatusFilter("all"); Q(""); if (today) { S(today); E(today); setRange("امروز"); void load(today, today, ""); } }}>نمایش جلسه‌های امروز</button>
            </div>
          )}
          {range === "امروز" && data.items.length > 0 && <div className="m2-attendance-summary">
            <div><strong>خلاصهٔ امروز</strong><small>{data.total.toLocaleString("fa")} جلسه · {data.items.filter((s) => s.marked < s.students).length.toLocaleString("fa")} حضور ثبت‌نشده</small></div>
            <span>{data.items.filter((s) => s.marked < s.students).length.toLocaleString("fa")} مورد</span>
          </div>}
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
