import Link from "next/link";
import { cookies } from "next/headers";
import { fa } from "../charts/format";
import { InsightFilters } from "./InsightFilters";
import { TrendChart, RankBars, Histogram, ScoreDonut, ChartEmpty } from "./InsightCharts";
import { PageHeader } from "../workspace/PageHeader";
import { ReportNavigation } from "./ReportNavigation";
import type { components } from "../identity/schema";
import "./insights.css";

type Data = components["schemas"]["Insights"];
const date = (s: string) =>
  s
    ? new Intl.DateTimeFormat("fa-IR", {
        year: "numeric",
        month: "short",
        day: "numeric",
        timeZone: "Asia/Tehran",
      }).format(new Date(s + "T12:00:00Z"))
    : "";

const KPI_ICONS = [
  <svg key="a" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round"><circle cx="9" cy="8" r="3.4" /><path d="M3.5 19.5c.8-3 2.9-4.5 5.5-4.5s4.7 1.5 5.5 4.5M16 5.2a3.4 3.4 0 0 1 0 5.9M17.6 15.3c1.6.6 2.6 2 3 4.2" /></svg>,
  <svg key="b" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="8.6" /><path d="m8.4 12.4 2.5 2.5 4.7-5.2" /></svg>,
  <svg key="c" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round"><circle cx="12" cy="12" r="8.6" /><path d="M12 7.4V12l3.2 2" /></svg>,
  <svg key="d" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round"><path d="M4 20V10M10 20V4M16 20v-8M21 20H3" /></svg>,
];

export async function InsightsScreen({
  center,
  query,
  canExams,
}: {
  center: string;
  query: Record<string, string>;
  canExams: boolean;
}) {
  const path = `/workspace/${encodeURIComponent(center)}/reports/insights`;
  const reportsHome = `/workspace/${encodeURIComponent(center)}/reports`;
  const source = query.source || (canExams ? "exams" : "learning");
  const q = { ...query, source };
  const cookie = (await cookies()).get("arezo_session");
  const response = await fetch(
    new URL(
      `/api/centers/${encodeURIComponent(center)}/reports/insights?` + new URLSearchParams(q),
      process.env.API_ORIGIN,
    ),
    {
      cache: "no-store",
      headers: { Cookie: "arezo_session=" + encodeURIComponent(cookie?.value ?? "") },
    },
  );

  if (!response.ok) {
    const p = await response.json().catch(() => null);
    const denied = response.status === 401 || response.status === 403;
    return (
      <section className="insights">
        <PageHeader title="نمودارهای آموزشی" description="روند و میانگین نمره‌های منتشرشده" />
        <ReportNavigation center={center} active="insights" />
        <div className="ins-denied" role="alert">
          <span className="ins-denied-icon" aria-hidden>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
              <rect x="5" y="10.5" width="14" height="9.5" rx="2.4" />
              <path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" />
              <circle cx="12" cy="15.2" r="1.5" fill="currentColor" stroke="none" />
            </svg>
          </span>
          <h2>{denied ? "دسترسی به این نمودارها ندارید" : "نمودارها دریافت نشد"}</h2>
          <p>
            {denied
              ? "این بخش برای نقش شما فعال نیست. اگر باید دسترسی داشته باشید، از مدیر مدرسه بخواهید مجوز «مشاهدهٔ گزارش‌ها» را برایتان فعال کند."
              : p?.message || "در دریافت داده‌ها مشکلی پیش آمد؛ کمی بعد دوباره تلاش کنید."}
          </p>
          <div className="ins-denied-actions">
            <Link className="ins-btn-primary" href={reportsHome}>بازگشت به گزارش‌ها</Link>
            <Link className="ins-btn-ghost" href={path}>تلاش با فیلترهای پیش‌فرض</Link>
          </div>
        </div>
      </section>
    );
  }

  const d = (await response.json()) as Data;
  const link = (patch: Record<string, string>) =>
    path + "?" + new URLSearchParams({ ...d.query, ...patch });
  const title = (options: Data["years"], id: string) =>
    options.find((o) => o.id === id)?.title || "انتخاب فعلی";
  const trend = d.trend.map((p) => ({
    ...p,
    label: source === "learning" ? "هفتهٔ " + date(p.date) : p.label,
    href:
      source === "exams"
        ? `/workspace/${center}/analysis/${p.id}`
        : d.query.student
          ? `/workspace/${center}/reports/students/${encodeURIComponent(d.query.student)}?section=learning&startsOn=${d.query.startsOn}&endsOn=${d.query.endsOn}`
          : undefined,
  }));
  const comparison = (points: Data["classes"], key: string) =>
    points.map((p) => ({
      ...p,
      href:
        p.id === "unclassified"
          ? undefined
          : link({ [key]: p.id, student: "", ...(key === "trackId" ? { classId: "" } : {}) }),
    }));
  const classes = comparison(d.classes, "classId");
  const tracks = comparison(d.tracks, "trackId");
  const hasAnyData =
    d.scored > 0 ||
    trend.some((p) => p.value !== null) ||
    classes.some((p) => p.value !== null) ||
    tracks.some((p) => p.value !== null);

  const kpis = [
    { label: "هنرجو در محدوده", value: fa(d.students), hint: undefined as string | undefined, tone: "is-blue" },
    { label: "نمرهٔ منتشرشده", value: fa(d.scored), hint: undefined, tone: "is-purple" },
    { label: "بدون نمرهٔ قابل محاسبه", value: fa(d.pending), hint: undefined, tone: "is-magenta" },
    {
      label: "میانگین نسبی",
      value: d.mean === null ? "—" : `${fa(d.mean)}٪`,
      hint: d.mean === null ? "دادهٔ ناکافی" : undefined,
      tone: "is-hero",
    },
  ];

  return (
    <section className="insights">
      <PageHeader
        title="نمودارهای آموزشی"
        description="از نمای مدرسه تا نتیجهٔ هر هنرجو؛ بر پایهٔ نمره‌های منتشرشده"
      />
      <ReportNavigation center={center} active="insights" />

      <nav className="insight-sources" aria-label="منبع نمودار">
        {canExams && (
          <Link aria-current={source === "exams" ? "page" : undefined} href={link({ source: "exams" })}>
            تحلیل آزمون‌ها
          </Link>
        )}
        <Link aria-current={source === "learning" ? "page" : undefined} href={link({ source: "learning" })}>
          پیشرفت درسی و فعالیت‌ها
        </Link>
      </nav>

      <InsightFilters key={JSON.stringify(d.query)} path={path} data={d} />

      <div className="ins-scope" aria-label="محدودهٔ تحلیل">
        <nav className="insight-breadcrumb">
          <Link href={link({ trackId: "", classId: "", student: "" })}>
            {d.assignedOnly ? "درس‌های مجاز شما" : "کل مدرسه"}
          </Link>
          {d.query.trackId && <Link href={link({ classId: "", student: "" })}>{title(d.trackOptions, d.query.trackId)}</Link>}
          {d.query.classId && <Link href={link({ student: "" })}>{title(d.classOptions, d.query.classId)}</Link>}
          {d.query.student && <span aria-current="page">{title(d.studentOptions, d.query.student)}</span>}
        </nav>
        <p className="insight-window">
          {d.query.yearId && <span className="ins-chip">{title(d.years, d.query.yearId)}</span>}
          <span className="ins-chip">{date(d.query.startsOn)} تا {date(d.query.endsOn)}</span>
          <span className="ins-chip">
            {source === "exams" ? "آخرین تحویل هر هنرجو در هر آزمون" : "فعالیت‌های آغازشده، آخرین ارزیابی منتشرشده"}
          </span>
          {d.assignedOnly && <span className="ins-chip is-warm">فقط درس‌های تخصیص‌یافته به شما</span>}
        </p>
      </div>

      <dl className="insight-summary">
        {kpis.map((k, i) => (
          <div key={k.label} className={`ins-kpi ${k.tone}`}>
            <span className="ins-kpi-icon" aria-hidden>{KPI_ICONS[i]}</span>
            <dt>{k.label}</dt>
            <dd>
              {k.value}
              {k.hint && <small>{k.hint}</small>}
            </dd>
          </div>
        ))}
      </dl>

      {d.unclassified > 0 && (
        <p className="insight-notice">
          <strong>{fa(d.unclassified)} نتیجه</strong> کلاس یا رشتهٔ قابل انتساب ندارد و در ردیف
          «دسته‌بندی‌نشده» حفظ شده است.
        </p>
      )}

      {!hasAnyData ? (
        <section className="ins-card ins-all-empty">
          <ChartEmpty hint="برای این بازه و محدوده هنوز نمرهٔ منتشرشده‌ای نیست. بازهٔ تاریخ را بزرگ‌تر کنید یا محدودهٔ دیگری (رشته، کلاس یا هنرجو) انتخاب کنید." />
          <Link className="ins-btn-ghost" href={path + "?source=" + source}>پاک‌کردن فیلترها</Link>
        </section>
      ) : (
        <>
          <TrendChart
            title={source === "exams" ? "روند نتایج آزمون‌ها" : "روند هفتگی نمره‌های درسی"}
            sub={
              source === "exams"
                ? "هر نقطه یک آزمون است؛ روی نقطه بزنید تا تحلیل آن آزمون باز شود"
                : "هر نقطه میانگین نمره‌های منتشرشدهٔ یک هفته (از شنبه) است"
            }
            points={trend}
            mean={d.mean}
          />
          <div className="insight-chart-grid">
            <RankBars
              title={d.query.student ? "نتایج هنرجو به تفکیک کلاس" : "مقایسهٔ کلاس‌ها"}
              sub="میانگین نمرهٔ نسبی؛ انتخاب نام کلاس، گزارش را محدود می‌کند"
              points={classes}
              emptyHint="هنوز کلاسی با نمرهٔ کافی در این محدوده نیست."
            />
            <RankBars
              title={d.query.student ? "نتایج هنرجو به تفکیک رشته" : "مقایسهٔ رشته‌ها"}
              sub="مقیاس مشترک؛ هر نتیجه یک بار در رشتهٔ منبع خود شمرده می‌شود"
              points={tracks}
              emptyHint="هنوز رشته‌ای با نمرهٔ کافی در این محدوده نیست."
            />
          </div>
          <div className="ins-bottom-grid">
            <Histogram points={d.bands} scored={d.scored} />
            <ScoreDonut scored={d.scored} pending={d.pending} />
          </div>
        </>
      )}

      {d.query.student && (
        <Link
          className="insight-person-link"
          href={`/workspace/${center}/reports/students/${encodeURIComponent(d.query.student)}`}
        >
          گزارش کامل این هنرجو ←
        </Link>
      )}

      <details className="insight-method">
        <summary>مبنای محاسبه و حدود تفسیر نمودارها</summary>
        <div>
          <p>هر کارنامهٔ آزمون یا ارزیابی فعالیت یک مشاهده است؛ میانگین، میانگین درصد نمره از بارم همان نتیجه است، نه میانگین میانگین کلاس‌ها. شمار نمره‌ها با تعداد هنرجویان فرق دارد. در نمای جمعی حداقل ۱۰ نمرهٔ معتبر و در نمای شخصی یک نمره لازم است؛ این حداقل تضمین اعتبار آماری نیست.</p>
          <p>{source === "exams" ? "فقط کارنامهٔ کامل، منتشرشده و سازگار با نسخهٔ سؤال، بارم و آخرین نسخهٔ کلید وارد میانگین می‌شود. کلید تازه تا انتشار دوبارهٔ کارنامه به نمرهٔ قبلی وصل نمی‌شود. کلاس و رشته از ثبت‌نام تاریخ‌دار فعلی در روز تحویل خوانده می‌شوند؛ این انتساب، سابقهٔ تغییرناپذیر زمان آزمون نیست و موارد مبهم دسته‌بندی نمی‌شوند." : "کلاس و رشته از ارائهٔ آموزشی خود فعالیت خوانده می‌شوند. معافیت و فعالیت لغوشده وارد مخرج نمی‌شوند؛ نبود نتیجهٔ منتشرشده، صفر تلقی نمی‌شود. میانگین این بخش نمرهٔ رسمی سالانه یا پودمانی نیست."}</p>
          <p>تغییر نمره بین آزمون‌ها یا فعالیت‌های متفاوت به‌تنهایی اثبات پیشرفت یا افت یادگیری نیست. محتوا، بارم، جمعیت و پوشش انتشار را هم بررسی کنید. مقادیر منفی یا بیش از ۱۰۰ پنهان نمی‌شوند. این نمودارها نمرهٔ منبع را تغییر نمی‌دهند.</p>
        </div>
      </details>
    </section>
  );
}
