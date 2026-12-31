"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  read,
  date,
  type Context,
  type Overview,
  type LearningOverview,
  type OverviewChoice,
} from "./types";
import { emptyOverview, overviewParams } from "./overview-filters";
import type { components } from "../identity/schema";
import "./mobile-reports.css";

type Insights = components["schemas"]["Insights"];
type Tab = "class" | "student" | "chart";
const PERIODS = [
  { days: 7, label: "این هفته" },
  { days: 30, label: "این ماه" },
  { days: 90, label: "سه ماه" },
];
const fa = (v: number, digits = 0) =>
  v.toLocaleString("fa", { maximumFractionDigits: digits });
function shift(today: string, days: number) {
  const d = new Date(today + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

/** Desktop keeps the existing screens untouched; mobile gets the app-like hub. */
export function ReportsHome({
  center,
  desktop,
  student,
}: {
  center: string;
  desktop: ReactNode;
  student: ReactNode;
}) {
  const [mobile, setMobile] = useState<boolean | null>(null);
  useEffect(() => {
    const media = window.matchMedia("(max-width: 750px)");
    const update = () => setMobile(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  if (mobile === true)
    return <MobileReports center={center} student={student} />;
  if (mobile === false) return <>{desktop}</>;
  return (
    <>
      <div className="reports-desktop-only">{desktop}</div>
      <MobileReports center={center} student={student} />
    </>
  );
}

type Attention = {
  student: string;
  name: string;
  reasons: string[];
  weight: number;
  ratio: number | null;
};

export function MobileReports({
  center,
  student,
}: {
  center: string;
  student: ReactNode;
}) {
  const api = `/api/centers/${encodeURIComponent(center)}/reports`;
  const root = `/workspace/${encodeURIComponent(center)}/reports`;
  const [tab, setTab] = useState<Tab>("class");
  const [studentVisited, setStudentVisited] = useState(false);
  const [today, setToday] = useState("");
  const [days, setDays] = useState(30);
  const [classId, setClassId] = useState("");
  const [classes, setClasses] = useState<OverviewChoice[]>([]);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [learning, setLearning] = useState<LearningOverview | null>(null);
  const [insights, setInsights] = useState<Insights | null>(null);
  const [prevMean, setPrevMean] = useState<number | null>(null);
  const [busy, setBusy] = useState(true);
  const [denied, setDenied] = useState(false);
  const [error, setError] = useState("");
  const generation = useRef(0);

  const load = useCallback(
    async (base: string, period: number, cls: string) => {
      const version = ++generation.current;
      setBusy(true);
      setError("");
      const endsOn = base;
      const startsOn = shift(base, period - 1);
      const query = {
        ...emptyOverview,
        startsOn,
        endsOn,
        classId: cls,
      };
      const insightParams = (from: string, to: string) =>
        new URLSearchParams({
          source: "learning",
          startsOn: from,
          endsOn: to,
          classId: cls,
        });
      try {
        const [att, learn, ins, prev] = await Promise.all([
          read<Overview>(
            api + "/overview?" + overviewParams({ ...query, order: "absent" }),
          ),
          read<LearningOverview>(
            api +
              "/learning-overview?" +
              overviewParams({ ...query, order: "overdue" }),
          ),
          read<Insights>(
            api + "/insights?" + insightParams(startsOn, endsOn),
          ).catch(() => null),
          read<Insights>(
            api +
              "/insights?" +
              insightParams(shift(startsOn, period), shift(startsOn, 1)),
          ).catch(() => null),
        ]);
        if (version !== generation.current) return;
        setOverview(att);
        setLearning(learn);
        setInsights(ins);
        setPrevMean(prev?.mean ?? null);
        setDenied(false);
      } catch (e) {
        if (version !== generation.current) return;
        const status = (e as { status?: number }).status;
        if (status === 401 || status === 403) {
          setDenied(true);
          setTab("student");
          setStudentVisited(true);
        }
        else setError(e instanceof Error ? e.message : "دریافت گزارش ممکن نشد.");
      } finally {
        if (version === generation.current) setBusy(false);
      }
    },
    [api],
  );

  useEffect(() => {
    if (!window.matchMedia("(max-width: 750px)").matches) return;
    const abort = new AbortController();
    (async () => {
      try {
        const c = await read<Context>(api + "/context", abort.signal);
        if (abort.signal.aborted) return;
        setToday(c.today);
        void load(c.today, 30, "");
        const options = await read<{ items: OverviewChoice[] }>(
          api +
            "/overview/options?" +
            overviewParams(
              {
                ...emptyOverview,
                startsOn: shift(c.today, 29),
                endsOn: c.today,
              },
              true,
            ) +
            "&kind=classes&q=",
          abort.signal,
        ).catch(() => ({ items: [] as OverviewChoice[] }));
        if (!abort.signal.aborted) setClasses(options.items);
      } catch (e) {
        if (!abort.signal.aborted) {
          setBusy(false);
          setError(e instanceof Error ? e.message : "بررسی دسترسی ممکن نشد.");
        }
      }
    })();
    return () => abort.abort();
  }, [api, load]);

  function pickPeriod(period: number) {
    setDays(period);
    if (today) void load(today, period, classId);
  }
  function pickClass(cls: string) {
    setClassId(cls);
    if (today) void load(today, days, cls);
  }

  const assignedOnly = overview?.assignedOnly ?? learning?.assignedOnly;
  const presence = overview?.summary.presencePercent ?? null;
  const ls = learning?.summary;
  const delivered = ls ? ls.submitted + ls.late + ls.scored : 0;
  const delivery =
    ls && ls.assignments > 0 ? (delivered / ls.assignments) * 100 : null;
  const mean = insights?.mean ?? null;
  const delta =
    mean !== null && prevMean !== null ? mean - prevMean : null;

  const attentionMap = new Map<string, Attention>();
  for (const row of learning?.rows.items ?? []) {
    const s = row.summary;
    if (!s.overdue && !s.missing) continue;
    const reasons: string[] = [];
    if (s.overdue) reasons.push(fa(s.overdue) + " تکلیف مهلت‌گذشته");
    else if (s.missing) reasons.push(fa(s.missing) + " تکلیف بدون تحویل");
    attentionMap.set(row.student, {
      student: row.student,
      name: row.name,
      reasons,
      weight: s.overdue * 3 + s.missing,
      ratio:
        s.assignments > 0
          ? (s.submitted + s.late + s.scored) / s.assignments
          : null,
    });
  }
  for (const row of overview?.rows.items ?? []) {
    const s = row.summary;
    if (!s.absent && !s.late) continue;
    const item = attentionMap.get(row.student) ?? {
      student: row.student,
      name: row.name,
      reasons: [],
      weight: 0,
      ratio: s.presencePercent !== null ? s.presencePercent / 100 : null,
    };
    if (s.absent) item.reasons.push(fa(s.absent) + " غیبت");
    else if (s.late) item.reasons.push(fa(s.late) + " تأخیر");
    item.weight += s.absent * 2 + s.late;
    attentionMap.set(row.student, item);
  }
  const attention = [...attentionMap.values()]
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 5);

  const trend = (insights?.trend ?? []).filter((p) => p.value !== null);
  const classBars = (insights?.classes ?? []).filter(
    (p) => p.value !== null,
  );

  return (
    <section className="mrep" aria-label="گزارش‌های من">
      <header className="mrep-head">
        <h1>گزارش‌های من</h1>
        <p>
          {assignedOnly
            ? "فقط کلاس‌های خودتان، در یک نگاه"
            : "کلاس‌ها و هنرجویان در محدودهٔ دسترسی شما، در یک نگاه"}
        </p>
      </header>

      <nav className="mrep-tabs" aria-label="بخش‌های گزارش">
        {(
          [
            ["class", "کلاس من"],
            ["student", "هنرجو"],
            ["chart", "نمودار"],
          ] as [Tab, string][]
        )
          .filter(([value]) => !denied || value === "student")
          .map(([value, label]) => (
          <button
            key={value}
            type="button"
            aria-pressed={tab === value}
            onClick={() => {
              setTab(value);
              if (value === "student") setStudentVisited(true);
            }}
          >
            {label}
          </button>
        ))}
      </nav>

      {tab !== "student" && (
        <div className="mrep-chips" role="group" aria-label="فیلتر گزارش">
          <button
            type="button"
            aria-pressed={!classId}
            onClick={() => pickClass("")}
          >
            همهٔ کلاس‌ها
          </button>
          {classes.map((c) => (
            <button
              key={c.id}
              type="button"
              aria-pressed={classId === c.id}
              onClick={() => pickClass(c.id)}
            >
              {c.title}
            </button>
          ))}
          <span className="mrep-chip-sep" aria-hidden="true" />
          {PERIODS.map((p) => (
            <button
              key={p.days}
              type="button"
              aria-pressed={days === p.days}
              onClick={() => pickPeriod(p.days)}
            >
              {p.label}
            </button>
          ))}
        </div>
      )}

      {tab === "student" ? (
        <div className="mrep-student">{studentVisited && student}</div>
      ) : denied ? (
        <div className="mrep-card mrep-empty">
          <h2>نمای تجمیعی کلاس برای شما فعال نیست</h2>
          <p>گزارش فردی هنرجو را از بخش «هنرجو» ببینید.</p>
          <button
            type="button"
            className="mrep-primary"
            onClick={() => {
              setTab("student");
              setStudentVisited(true);
            }}
          >
            گزارش هنرجو
          </button>
        </div>
      ) : error ? (
        <div className="mrep-card mrep-empty" role="alert">
          <p>{error}</p>
          <button
            type="button"
            className="mrep-primary"
            onClick={() => today && void load(today, days, classId)}
          >
            تلاش دوباره
          </button>
        </div>
      ) : busy && !overview ? (
        <p className="mrep-loading" role="status">
          در حال آماده‌سازی گزارش کلاس…
        </p>
      ) : (
        <>
          {tab === "class" && (
            <>
              <div className="mrep-kpis">
                <div className="mrep-kpi is-hero">
                  <span>میانگین کلاس</span>
                  <strong>{mean === null ? "—" : fa(mean, 1) + "٪"}</strong>
                  <small>
                    {delta !== null
                      ? (delta >= 0 ? "▲ " : "▼ ") +
                        fa(Math.abs(delta), 1) +
                        "٪ از دورهٔ قبل"
                      : insights
                        ? fa(insights.students) + " هنرجو در محدوده"
                        : "نمرهٔ منتشرشده‌ای نیست"}
                  </small>
                </div>
                <div className="mrep-kpi">
                  <span>حضور</span>
                  <strong>
                    {presence === null ? "—" : fa(presence, 1) + "٪"}
                  </strong>
                  <small>
                    {overview
                      ? fa(overview.absentStudents) + " هنرجو دارای غیبت"
                      : ""}
                  </small>
                </div>
                <div className="mrep-kpi">
                  <span>تحویل تکلیف</span>
                  <strong>
                    {delivery === null ? "—" : fa(delivery, 1) + "٪"}
                  </strong>
                  <small>
                    {learning
                      ? fa(learning.overdueStudents) + " نفر عقب‌اند"
                      : ""}
                  </small>
                </div>
              </div>

              <section className="mrep-card" aria-label="نیازمند توجه">
                <div className="mrep-card-head">
                  <h2>نیازمند توجه</h2>
                  <Link href={root + "/learning-overview"}>همه ›</Link>
                </div>
                {attention.length ? (
                  <ul className="mrep-attention">
                    {attention.map((item) => (
                      <li key={item.student}>
                        <span className="mrep-avatar" aria-hidden="true">
                          {item.name.trim().charAt(0) || "؟"}
                        </span>
                        <div className="mrep-attention-body">
                          <strong>{item.name}</strong>
                          <small>{item.reasons.join(" · ")}</small>
                          {item.ratio !== null && (
                            <span
                              className="mrep-bar"
                              role="img"
                              aria-label={
                                "نسبت انجام " +
                                fa(Math.min(100, item.ratio * 100)) +
                                " درصد"
                              }
                            >
                              <i
                                style={{
                                  width:
                                    Math.max(
                                      4,
                                      Math.min(100, item.ratio * 100),
                                    ) + "%",
                                }}
                              />
                            </span>
                          )}
                        </div>
                        <Link
                          className="mrep-follow"
                          href={
                            root +
                            "/students/" +
                            encodeURIComponent(item.student)
                          }
                        >
                          پیگیری
                        </Link>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mrep-note">
                    در این بازه هنرجوی نیازمند پیگیری فوری نیست.
                  </p>
                )}
              </section>

              <section className="mrep-card" aria-label="روند نمرهٔ کلاس">
                <div className="mrep-card-head">
                  <h2>روند نمرهٔ کلاس</h2>
                  <button
                    type="button"
                    className="mrep-link"
                    onClick={() => setTab("chart")}
                  >
                    جزئیات ›
                  </button>
                </div>
                <Trend points={trend} />
              </section>
            </>
          )}

          {tab === "chart" && (
            <>
              <section className="mrep-card" aria-label="روند نمره‌ها">
                <div className="mrep-card-head">
                  <h2>روند هفتگی نمره‌ها</h2>
                  {mean !== null && (
                    <span className="mrep-mean">میانگین {fa(mean, 1)}٪</span>
                  )}
                </div>
                <Trend points={trend} large />
                <p className="mrep-note">
                  هر نقطه میانگین نمره‌های منتشرشدهٔ یک هفته است.
                </p>
              </section>
              {!!classBars.length && (
                <section className="mrep-card" aria-label="مقایسهٔ کلاس‌ها">
                  <div className="mrep-card-head">
                    <h2>مقایسهٔ کلاس‌ها</h2>
                  </div>
                  <ul className="mrep-class-bars">
                    {classBars.map((p) => (
                      <li key={p.id}>
                        <div>
                          <strong>{p.label}</strong>
                          <span>{fa(p.value ?? 0, 1)}٪</span>
                        </div>
                        <span className="mrep-bar">
                          <i
                            style={{
                              width:
                                Math.max(4, Math.min(100, p.value ?? 0)) +
                                "%",
                            }}
                          />
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              <Link className="mrep-primary mrep-full-link" href={root + "/insights"}>
                نمودارهای کامل آموزشی
              </Link>
            </>
          )}
          {busy && (
            <p className="mrep-loading" role="status">
              در حال به‌روزرسانی…
            </p>
          )}
        </>
      )}
    </section>
  );
}

function Trend({
  points,
  large = false,
}: {
  points: { date: string; value: number | null }[];
  large?: boolean;
}) {
  const values = points
    .map((p) => p.value)
    .filter((v): v is number => v !== null);
  if (values.length < 2)
    return (
      <p className="mrep-note">
        برای رسم روند، هنوز نمرهٔ منتشرشدهٔ کافی در این بازه نیست.
      </p>
    );
  const w = 320;
  const h = large ? 150 : 104;
  const pad = 14;
  const min = Math.min(...values, 0);
  const max = Math.max(...values, 100);
  const x = (i: number) => pad + (i * (w - pad * 2)) / (values.length - 1);
  const y = (v: number) =>
    h - pad - ((v - min) / Math.max(1, max - min)) * (h - pad * 2);
  const line = values.map((v, i) => x(i) + "," + y(v)).join(" ");
  return (
    <figure className="mrep-trend">
      <svg
        viewBox={`0 0 ${w} ${h}`}
        role="img"
        aria-label={
          "روند نمره از " +
          fa(values[0], 1) +
          " تا " +
          fa(values[values.length - 1], 1) +
          " درصد"
        }
      >
        <polygon
          points={`${pad},${h - pad} ${line} ${w - pad},${h - pad}`}
          className="mrep-trend-area"
        />
        <polyline points={line} className="mrep-trend-line" />
        {values.map((v, i) => (
          <circle key={i} cx={x(i)} cy={y(v)} r="4" className="mrep-trend-dot" />
        ))}
      </svg>
      <figcaption>
        <span>{date(points[0].date)}</span>
        <span>{date(points[points.length - 1].date)}</span>
      </figcaption>
    </figure>
  );
}
