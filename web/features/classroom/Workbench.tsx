"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { GradebookResults } from "./Results";
import { Pagination } from "../attendance/Pagination";
import {
  root,
  base,
  read,
  date,
  clock,
  score,
  stateTitle,
  type Course,
  type Activity,
  type Page,
  type Lesson,
  type BoardRow,
} from "./types";
export function Workbench({ center, id }: { center: string; id: string }) {
  const [c, C] = useState<Course | null>(null),
    [tab, T] = useState("activities"),
    [activities, A] = useState<Page<Activity> | null>(null),
    [lessons, L] = useState<Page<Lesson> | null>(null),
    [board, D] = useState<Page<BoardRow> | null>(null),
    [q, Q] = useState(""),
    [applied, Applied] = useState(""),
    [module, M] = useState(0),
    [archived, Z] = useState(false),
    [busy, B] = useState(false),
    [error, E] = useState("");
  const generation = useRef(0);
  const api = root(center) + "/courses/" + id,
    href = base(center) + "/" + id;
  async function load(
    kind = tab,
    p = 1,
    query = applied,
    mod = module,
    archive = archived,
  ) {
    const n = ++generation.current;
    B(true);
    E("");
    try {
      const params = new URLSearchParams({
        page: String(p),
        q: query,
        module: String(mod),
        state: archive ? "deleted" : "",
      });
      const url = api + "/" + kind + "?" + params;
      if (kind === "activities") {
        const d = await read<Page<Activity>>(url);
        if (n === generation.current) A(d);
      } else if (kind === "sessions") {
        const d = await read<Page<Lesson>>(url);
        if (n === generation.current) L(d);
      } else {
        const d = await read<Page<BoardRow>>(url);
        if (n === generation.current) D(d);
      }
      if (n === generation.current) Applied(query);
    } catch (e) {
      if (n === generation.current)
        E(e instanceof Error ? e.message : "خطا در دریافت میزکار");
    } finally {
      if (n === generation.current) B(false);
    }
  }
  useEffect(() => {
    const abort = new AbortController();
    C(null);
    A(null);
    L(null);
    D(null);
    T("activities");
    M(0);
    Z(false);
    Q("");
    Applied("");
    read<Course>(api, abort.signal)
      .then((d) => {
        C(d);
        void load("activities", 1, "");
      })
      .catch((e) => {
        if (!abort.signal.aborted) E(e.message);
      });
    return () => {
      abort.abort();
      generation.current++;
    };
  }, [api]);
  function switchTab(v: string) {
    A(null);
    L(null);
    D(null);
    T(v);
    Q("");
    Applied("");
    void load(v, 1, "");
  }
  return (
    <div className="learning-page">
      {error && (
        <p className="learning-error" role="alert">
          {error}
        </p>
      )}
      {!c ? (
        <p>در حال دریافت میزکار…</p>
      ) : (
        <>
          <section className="learning-course-heading">
            <div>
              <span className="learning-eyebrow">{c.yearTitle}</span>
              <h2>{c.title}</h2>
              <p>
                {c.classTitle} · {date(c.startsOn)} تا {date(c.endsOn)}
              </p>
            </div>
            <span className="learning-badge">
              {c.staff ? "میزکار دبیر و مدیریت" : "میزکار هنرجو"}
            </span>
          </section>
          <nav className="learning-tabs" aria-label="بخش‌های میزکار درس">
            {[
              { id: "activities", title: "تکالیف و ارزیابی" },
              { id: "sessions", title: "جلسات و حضور و غیاب" },
              { id: "grades", title: "دفتر نمره" },
            ].map((t) => (
              <button
                type="button"
                key={t.id}
                aria-current={tab === t.id ? "page" : undefined}
                onClick={() => switchTab(t.id)}
              >
                {t.title}
              </button>
            ))}
          </nav>
          {tab === "activities" && (
            <>
              <div className="learning-toolbar">
                <form
                  className="learning-search"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void load(tab, 1, q);
                  }}
                >
                  <label>
                    جست‌وجوی فعالیت
                    <input
                      value={q}
                      maxLength={100}
                      onChange={(e) => Q(e.target.value)}
                      placeholder="عنوان تکلیف یا ارزیابی"
                    />
                  </label>
                  <button disabled={busy}>جست‌وجو</button>
                </form>
                {c.staff && (
                  <label className="learning-check">
                    <input
                      type="checkbox"
                      checked={archived}
                      onChange={(e) => {
                        Z(e.target.checked);
                        void load(tab, 1, applied, module, e.target.checked);
                      }}
                    />
                    بایگانی پیش‌نویس‌ها
                  </label>
                )}
                {c.active && (c.canAssign || c.canGrade) && (
                  <Link
                    className="learning-link learning-primary"
                    href={href + "/activities/new"}
                  >
                    تعریف فعالیت جدید +
                  </Link>
                )}
              </div>
              {activities && (
                <>
                  <div className="learning-activity-list">
                    {activities.items.map((a) => (
                      <article key={a.id}>
                        <div>
                          <span className="learning-eyebrow">
                            {a.kind === "assignment"
                              ? "تکلیف"
                              : "ارزیابی کلاسی / عملی"}
                            {a.moduleTitle ? " · " + a.moduleTitle : ""}
                          </span>
                          <h2>{a.title}</h2>
                          <p>
                            موعد: {date(a.dueAt.slice(0, 10))} ·{" "}
                            <bdi>{a.dueAt.slice(11)}</bdi>
                          </p>
                        </div>
                        <div className="learning-card-footer">
                          <span className="learning-badge">
                            {stateTitle(a.state)}
                          </span>
                          <span>سقف نمره {score(a.maxScore)}</span>
                          {c.staff && (
                            <small>
                              {a.submitted.toLocaleString("fa")} تحویل ·{" "}
                              {a.released.toLocaleString("fa")} نتیجهٔ منتشرشده
                            </small>
                          )}
                          <Link
                            className="learning-link"
                            href={href + "/activities/" + a.id}
                          >
                            بازکردن فعالیت ←
                          </Link>
                        </div>
                      </article>
                    ))}
                  </div>
                  {!activities.items.length && (
                    <p className="learning-empty">
                      فعالیتی در این بخش پیدا نشد.
                    </p>
                  )}
                  <Pagination
                    page={activities.page}
                    total={activities.total}
                    size={activities.pageSize}
                    disabled={busy}
                    label="صفحه‌بندی فعالیت‌ها"
                    onChange={(p) => void load(tab, p)}
                  />
                </>
              )}
            </>
          )}
          {tab === "sessions" && (
            <>
              <p className="learning-hint">
                جلسات از برنامهٔ قطعی و اصلاحات آن خوانده می‌شوند؛ نزدیک‌ترین
                جلسات به امروز ابتدا نمایش داده می‌شوند. ورود به دفتر، به اختیار
                حضور و غیاب همان جلسه نیاز دارد.
              </p>
              {lessons && (
                <>
                  <div className="learning-activity-list">
                    {lessons.items.map((s) => (
                      <article key={s.id}>
                        <div>
                          <h2>
                            {date(s.date)}
                            {s.date === c.today ? " · امروز" : ""}
                          </h2>
                          <p>
                            <bdi>
                              {clock(s.startMinute)}–{clock(s.endMinute)}
                            </bdi>{" "}
                            ·{" "}
                            {s.state === "cancelled"
                              ? "لغوشده"
                              : s.changeKind === "makeup"
                                ? "جبرانی"
                                : s.changeKind === "reschedule"
                                  ? "جایگزین"
                                  : "برنامهٔ قطعی"}
                          </p>
                        </div>
                        <div className="learning-card-footer">
                          {s.canAttend && (
                            <Link
                              className="learning-link"
                              href={`/workspace/${encodeURIComponent(center)}/attendance/${s.id}`}
                            >
                              دفتر حضور و غیاب ←
                            </Link>
                          )}
                          {c.active && (c.canAssign || c.canGrade) && (
                            <Link
                              className="learning-link"
                              href={href + "/activities/new?session=" + s.id}
                            >
                              فعالیت مرتبط با جلسه +
                            </Link>
                          )}
                        </div>
                      </article>
                    ))}
                  </div>
                  {!lessons.items.length && (
                    <p className="learning-empty">
                      جلسهٔ منتشرشده‌ای برای این درس وجود ندارد.
                    </p>
                  )}
                  <Pagination
                    page={lessons.page}
                    total={lessons.total}
                    size={lessons.pageSize}
                    disabled={busy}
                    label="صفحه‌بندی جلسات درس"
                    onChange={(p) => void load(tab, p)}
                  />
                </>
              )}
            </>
          )}
          {tab === "grades" && (
            <>
              <details className="learning-hint">
                <summary>میانگین آموزشی از ۲۰؛ نمرهٔ رسمی کارنامه نیست.</summary>
                <p>
                  این میانگین آموزشی از نمرات منتشرشده، متناسب با سقف و وزن هر
                  فعالیت و از ۲۰ محاسبه می‌شود؛ نمرهٔ رسمی کارنامه نیست.
                  ارزیابی‌نشده صفر محسوب نمی‌شود و معافیت در میانگین وزن ندارد.
                </p>
              </details>
              <form
                className="learning-search"
                onSubmit={(e) => {
                  e.preventDefault();
                  void load(tab, 1, q);
                }}
              >
                {c.modules.length > 0 && (
                  <label>
                    پودمان
                    <select
                      value={module}
                      onChange={(e) => {
                        D(null);
                        M(Number(e.target.value));
                        void load(tab, 1, applied, Number(e.target.value));
                      }}
                    >
                      <option value={0}>همهٔ پودمان‌ها</option>
                      {c.modules.map((name, i) => (
                        <option key={i} value={i + 1}>
                          {name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {c.staff && (
                  <label>
                    جست‌وجوی هنرجو
                    <input
                      value={q}
                      maxLength={100}
                      onChange={(e) => Q(e.target.value)}
                    />
                  </label>
                )}
                <button disabled={busy}>نمایش دفتر نمره</button>
              </form>
              {board && (
                <>
                  <GradebookResults items={board.items} />
                  {!board.items.length && (
                    <p className="learning-empty">
                      هنوز مخاطب فعالیت منتشرشده‌ای برای این بخش وجود ندارد.
                    </p>
                  )}
                  <Pagination
                    page={board.page}
                    total={board.total}
                    size={board.pageSize}
                    disabled={busy}
                    label="صفحه‌بندی دفتر نمره"
                    onChange={(p) => void load(tab, p)}
                  />
                </>
              )}
            </>
          )}
          {busy && <p role="status">در حال دریافت…</p>}
        </>
      )}
    </div>
  );
}
