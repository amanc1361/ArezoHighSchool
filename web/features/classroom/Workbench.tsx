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
  timeOf,
  clock,
  score,
  stateTitle,
  type Course,
  type Activity,
  type Page,
  type Lesson,
  type BoardRow,
} from "./types";
import styles from "./workbench.module.css";
import { ClassRegister } from "./register/ClassRegister";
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
    [activityFilter, setActivityFilter] = useState<"all" | "pending" | "draft">("all"),
    [busy, B] = useState(false),
    [error, E] = useState("");
  const generation = useRef(0);
  const [registerBlocked, blockRegister] = useState(false);
  const request = useRef<AbortController | null>(null);
  const lastRequest = useRef({
    kind: "activities",
    p: 1,
    query: "",
    mod: 0,
    archive: false,
  });
  const [attempt, retry] = useState(0);
  const api = root(center) + "/courses/" + id,
    href = base(center) + "/" + id;
  async function load(
    kind = tab,
    p = 1,
    query = applied,
    mod = module,
    archive = archived,
  ) {
    lastRequest.current = { kind, p, query, mod, archive };
    const n = ++generation.current;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    A(null);
    L(null);
    D(null);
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
        const d = await read<Page<Activity>>(url, controller.signal);
        if (n === generation.current) A(d);
      } else if (kind === "sessions") {
        const d = await read<Page<Lesson>>(url, controller.signal);
        if (n === generation.current) L(d);
      } else {
        const d = await read<Page<BoardRow>>(url, controller.signal);
        if (n === generation.current) D(d);
      }
      if (n === generation.current) {
        Applied(query);
        const url = new URL(window.location.href);
        url.searchParams.set("tab", kind);
        for (const [key, value] of Object.entries({ q: query, page: p > 1 ? String(p) : "", module: mod ? String(mod) : "", archived: archive ? "1" : "" })) {
          if (value) url.searchParams.set(key, value); else url.searchParams.delete(key);
        }
        window.history.replaceState(null, "", url);
      }
    } catch (e) {
      if (n === generation.current && !controller.signal.aborted)
        E(e instanceof Error ? e.message : "خطا در دریافت میزکار");
    } finally {
      if (n === generation.current) B(false);
    }
  }
  useEffect(() => {
    const abort = new AbortController();
    B(true);
    E("");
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
        const requested = new URLSearchParams(window.location.search).get("tab");
        const initial = requested && ["register", "activities", "sessions", "grades"].includes(requested) && (requested !== "register" || d.staff) ? requested : d.staff ? "register" : "activities";
        T(initial);
        const params = new URLSearchParams(window.location.search);
        const query = params.get("q") || "", mod = Math.max(0, Number(params.get("module")) || 0), archive = d.staff && params.get("archived") === "1";
        Q(query); Applied(query); M(mod); Z(archive);
        if (initial === "register") B(false);
        else void load(initial, Math.max(1, Number(params.get("page")) || 1), query, mod, archive);
      })
      .catch((e) => {
        if (!abort.signal.aborted) {
          E(e.message);
          B(false);
        }
      });
    return () => {
      abort.abort();
      request.current?.abort();
      generation.current++;
    };
  }, [api, attempt]);
  function switchTab(v: string) {
    if (registerBlocked) return;
    A(null);
    L(null);
    D(null);
    T(v);
    Q("");
    Applied("");
    const url = new URL(window.location.href);
    url.searchParams.set("tab", v);
    for (const key of ["q", "page", "module", "archived"]) url.searchParams.delete(key);
    M(0); Z(false);
    window.history.replaceState(null, "", url);
    if (v !== "register") void load(v, 1, "", 0, false);
  }
  return (
    <div className={`learning-page m2-workbench ${styles.workbench} ${tab === "register" ? styles.registerWorkbench : ""}`}>
      {error && (
        <div className="learning-error" role="alert">
          {error}
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              if (!c) {
                retry((v) => v + 1);
                return;
              }
              const r = lastRequest.current;
              void load(r.kind, r.p, r.query, r.mod, r.archive);
            }}
          >
            تلاش دوباره
          </button>
        </div>
      )}
      {!c ? (
        busy ? (
          <div className={styles.loading} role="status">
            <progress aria-label="دریافت میزکار" />
            در حال دریافت میزکار…
          </div>
        ) : null
      ) : (
        <>
          <section className={"learning-course-heading " + (tab === "register" ? styles.registerCourse : "")}>
            <div>
              <h2>{c.title}</h2>
              <p>
                {c.classTitle} · {c.yearTitle}
              </p>
            </div>
            {tab !== "register" && <span className="learning-badge">
              {c.staff ? "میزکار دبیر و مدیریت" : "میزکار هنرجو"}
            </span>}
          </section>
          <div className={styles.registerNavigation}>
          <nav className="learning-tabs" aria-label="بخش‌های میزکار درس">
            {[
              ...(c.staff ? [{ id: "register", title: "دفتر کلاس" }] : []),
              { id: "activities", title: "تکلیف‌ها" },
              { id: "sessions", title: "جلسه‌ها" },
              { id: "grades", title: "نمره‌ها" },
            ].map((t) => (
              <button
                type="button"
                key={t.id}
                aria-pressed={tab === t.id}
                aria-label={t.title}
                disabled={registerBlocked && tab !== t.id}
                onClick={() => switchTab(t.id)}
              >
                {t.title}
              </button>
            ))}
          </nav>
          </div>
          {tab === "register" && <ClassRegister center={center} course={c} onStateChange={blockRegister} />}
          {tab === "activities" && (
            <>
              {activities?.items[0] && <div className="course-hero">
                <span className="course-hero-tag"><i />{activities.items[0].kind === "assignment" ? "تکلیف در پیش" : "ارزیابی در پیش"} · موعد {date(activities.items[0].dueAt.slice(0, 10))}</span>
                <h3>{activities.items[0].title}</h3>
                <p>{c.title} · سقف نمره {score(activities.items[0].maxScore)}</p>
                <div className="course-hero-row">
                  <div className="course-hero-meta">{stateTitle(activities.items[0].state)}<span>{c.staff ? activities.items[0].submitted.toLocaleString("fa") + " تحویل ثبت شده" : "برای تحویل یا مشاهده باز کنید"}</span></div>
                  <Link className="course-hero-button" href={href + "/activities/" + activities.items[0].id}>{c.staff ? "بررسی تحویل‌ها" : "تحویل تکلیف"}</Link>
                </div>
              </div>}
              <div className="learning-toolbar">
                <form
                  className="learning-search"
                  aria-label="جست‌وجوی فعالیت"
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
                    <span className="m2-fab-label">+ تکلیف جدید</span><span className="m2-desktop-label">تعریف فعالیت جدید +</span>
                  </Link>
                )}
              </div>
              {activities && (
                <>
                  <div className="activity-filter-chips" role="group" aria-label="وضعیت تکلیف‌ها">
                    <button type="button" aria-pressed={activityFilter === "all"} onClick={() => setActivityFilter("all")}>همه</button>
                    <button type="button" aria-pressed={activityFilter === "pending"} onClick={() => setActivityFilter("pending")}>در انتظار بررسی · {activities.items.filter((a) => a.submitted > a.graded).length.toLocaleString("fa")}</button>
                    <button type="button" aria-pressed={activityFilter === "draft"} onClick={() => setActivityFilter("draft")}>پیش‌نویس</button>
                  </div>
                  <ul className={`${styles.rows} m2-activity-rows`} aria-label="فعالیت‌های درس">
                    {activities.items.filter((a) => activityFilter === "all" || (activityFilter === "pending" ? a.submitted > a.graded : a.state === "draft")).map((a) => (
                      <li key={a.id}>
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
                            <bdi>{timeOf(a.dueAt)}</bdi>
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
                          {c.staff && a.students > 0 && <span className="m2-progress" aria-hidden="true"><i style={{ width: Math.min(100, Math.round(a.submitted * 100 / a.students)) + "%" }} /></span>}
                          <Link
                            className="learning-link"
                            aria-label={`بازکردن فعالیت ${a.title}`}
                            href={href + "/activities/" + a.id}
                          >
                            بازکردن فعالیت ←
                          </Link>
                        </div>
                      </li>
                    ))}
                  </ul>
                  {!activities.items.filter((a) => activityFilter === "all" || (activityFilter === "pending" ? a.submitted > a.graded : a.state === "draft")).length && (
                    <div className="learning-empty">
                      <strong>فعالیتی در این بخش پیدا نشد</strong>
                      {c.active && (c.canAssign || c.canGrade) && <Link href={href + "/activities/new"}>تکلیف جدید</Link>}
                    </div>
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
                  <ul className={`${styles.rows} m2-lesson-rows`} aria-label="جلسات درس">
                    {lessons.items.map((s) => (
                      <li key={s.id}>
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
                              aria-label={`دفتر حضور و غیاب ${date(s.date)}، ${clock(s.startMinute)}`}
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
                      </li>
                    ))}
                  </ul>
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
          {busy && (
            <div className={styles.loading} role="status">
              <progress aria-label="دریافت بخش میزکار" />
              در حال دریافت…
            </div>
          )}
        </>
      )}
    </div>
  );
}
