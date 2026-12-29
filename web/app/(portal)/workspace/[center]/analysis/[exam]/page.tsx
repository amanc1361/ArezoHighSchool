import Link from "next/link";
import { Reliability, Discrimination } from "../../../../../../features/analysis/Psychometrics";
import { RubricAnalysis } from "../../../../../../features/analysis/RubricAnalysis";
import { ScoreDistribution, OptionDistribution } from "../../../../../../features/analysis/Distributions";
import { Donut, StackBar, difficulty, difficultyLabel, fa, clampPct } from "../../../../../../features/analysis/Visuals";
import type { components } from "../../../../../../features/identity/schema";
import { analysisData } from "../../../../../../features/analysis/server";
import { PageHeader } from "../../../../../../features/workspace/PageHeader";
import { PageLinks } from "../../../../../../components/navigation/PageLinks";
import "../../../../../../features/analysis/analysis.css";
export const metadata = { title: "تحلیل سؤال‌های آزمون | آرزو" };
const MANUAL = ["essay", "file", "artwork"];
export default async function Analysis({ params, searchParams }: { params: Promise<{ center: string; exam: string }>; searchParams: Promise<{ page?: string; keyVersion?: string }> }) {
  const { center, exam } = await params, query = await searchParams, root = `/workspace/${encodeURIComponent(center)}/analysis`;
  const { data: d, error } = await analysisData<components["schemas"]["ExamAnalysis"]>(center, "/" + encodeURIComponent(exam) + "?" + new URLSearchParams(query));
  if (!d) return <section className="stack analysis"><PageHeader title="تحلیل آزمون" back={{ href: root, label: "آزمون‌های قابل تحلیل" }} /><p role="alert" className="av-alert">{error}</p></section>;

  const base = (d.page - 1) * d.pageSize;
  const pctOf = (q: (typeof d.questions)[number]) => MANUAL.includes(q.kind) ? q.meanPercent : q.correctPercent;
  const buckets = { easy: 0, medium: 0, hard: 0, none: 0 };
  d.questions.forEach((q) => { buckets[difficulty(pctOf(q))] += 1; });
  const scored = d.questions.map((q, i) => ({ q, n: base + i + 1, pct: pctOf(q) })).filter((x) => x.pct !== null);
  const hardest = scored.length ? scored.reduce((a, b) => (b.pct! < a.pct! ? b : a)) : null;
  const easiest = scored.length ? scored.reduce((a, b) => (b.pct! > a.pct! ? b : a)) : null;
  const submitRate = d.started ? (d.submitted / d.started) * 100 : null;

  return <section className="stack analysis">
    <PageHeader title={d.title} description="تحلیل سؤال‌ها · آخرین تلاش تحویل‌شدهٔ هر هنرجو" back={{ href: root, label: "آزمون‌های قابل تحلیل" }} />

    <div className="av-toolbar">
      <nav className="av-tabs" aria-label="گزارش‌های این آزمون">
        <span className="av-tab is-current" aria-current="page">تحلیل سؤال‌ها</span>
        <Link className="av-tab" href={root + "/" + exam + "/groups?keyVersion=" + d.keyVersion}>مقایسهٔ گروه‌ها</Link>
        <Link className="av-tab" href={root + "/" + exam + "/ranking?keyVersion=" + d.keyVersion}>رتبه‌های مشترک</Link>
      </nav>
      <form className="av-keyform" action={root + "/" + exam}>
        <label htmlFor="analysis-key">نسخهٔ کلید</label>
        <select id="analysis-key" name="keyVersion" defaultValue={d.keyVersion}>
          {d.keyVersions.map((v) => <option key={v} value={v}>{v === 0 ? "کلید اولیه" : "نسخهٔ " + fa(v, 0)}</option>)}
        </select>
        <button type="submit">نمایش</button>
      </form>
    </div>

    <div className="av-kpis">
      <div className="av-kpi av-kpi-hero">
        <Donut value={submitRate} label={submitRate === null ? "—" : `${fa(submitRate, 0)}٪`} sub="نرخ تحویل" tone="yellow" size={92} />
        <div className="av-kpi-hero-text">
          <strong>{fa(d.submitted, 0)} <small>از {fa(d.started, 0)}</small></strong>
          <span>هنرجو تحویل داده‌اند</span>
          {d.repeatSubmissions > 0 && <small>{fa(d.repeatSubmissions, 0)} تحویل تکراری کنار گذاشته شده</small>}
        </div>
      </div>
      {([["شروع‌کننده", d.started], ["تحویل‌دهنده", d.submitted], ["در حال انجام", d.active], ["در انتظار ثبت انقضا", d.awaitingExpiry]] as const).map(([label, value]) => (
        <div key={label} className="av-kpi"><span>{label}</span><strong>{fa(value, 0)}</strong></div>
      ))}
    </div>

    {!d.submitted && <p className="av-empty-inline">هنوز تلاشی تحویل نشده است. با تحویل پاسخ‌برگ‌ها، نقشهٔ سختی و پوشش دادهٔ سؤال‌ها اینجا مشخص می‌شود.</p>}

    {d.questions.length > 0 && (
      <section className="av-card av-heatmap-card" aria-labelledby="av-heat-title">
        <header className="av-card-head">
          <h2 id="av-heat-title">نقشهٔ سختی سؤال‌ها</h2>
          <span className="av-chip">{fa(d.questions.length, 0)} سؤال این صفحه</span>
        </header>
        <div className="av-heat-summary">
          <span className="av-chip av-chip-easy">آسان {fa(buckets.easy, 0)}</span>
          <span className="av-chip av-chip-medium">متوسط {fa(buckets.medium, 0)}</span>
          <span className="av-chip av-chip-hard">سخت {fa(buckets.hard, 0)}</span>
          {buckets.none > 0 && <span className="av-chip av-chip-none">بدون داده {fa(buckets.none, 0)}</span>}
          {hardest && <a className="av-heat-extreme" href={`#av-q-${hardest.q.id}`}>سخت‌ترین: سؤال {fa(hardest.n, 0)} ({fa(hardest.pct!)}٪)</a>}
          {easiest && easiest.q.id !== hardest?.q.id && <a className="av-heat-extreme" href={`#av-q-${easiest.q.id}`}>آسان‌ترین: سؤال {fa(easiest.n, 0)} ({fa(easiest.pct!)}٪)</a>}
        </div>
        <ol className="av-heatmap">
          {d.questions.map((q, i) => {
            const pct = pctOf(q), level = difficulty(pct), r = q.discrimination.correlation;
            const weakDisc = r !== null && r < 0.2;
            return (
              <li key={q.id}>
                <a href={`#av-q-${q.id}`} className={`av-heat-cell av-heat-${level}${weakDisc ? " has-weak-disc" : ""}`}
                  title={`سؤال ${fa(base + i + 1, 0)} · ${difficultyLabel[level]}${pct === null ? "" : ` · ${MANUAL.includes(q.kind) ? "میانگین نمره" : "پاسخ کامل"} ${fa(pct)}٪`}${r === null ? "" : ` · تمیز ${fa(r, 2)}`}${weakDisc ? " · تمیز ضعیف" : ""}`}>
                  <b>{fa(base + i + 1, 0)}</b>
                  <small>{pct === null ? "—" : `${fa(pct, 0)}٪`}</small>
                  {weakDisc && <i aria-hidden="true" />}
                </a>
              </li>
            );
          })}
        </ol>
        <p className="av-note">رنگ هر خانه از درصد پاسخ کامل (یا میانگین نمرهٔ سؤال تشریحی) است: آسان ≥۷۰٪، متوسط ۴۰–۷۰٪، سخت &lt;۴۰٪. نقطهٔ زرد یعنی تمیز سؤال ضعیف است. برای جزئیات روی خانه بزنید.</p>
      </section>
    )}

    <div className="av-two-col">
      <ScoreDistribution data={d.scores} minimum={d.minimum} />
      <Reliability data={d.reliability} />
    </div>

    <details className="av-details av-method">
      <summary>مبنای خواندن این گزارش</summary>
      <div>
        <p>فقط ارائهٔ سؤال فعال از سرور ثبت می‌شود؛ ثبت ارائه به معنی تأیید خواندن سؤال نیست. سؤال‌های صرفاً موجود در پاسخ‌برگ و تلاش‌های قدیمیِ بدون ثبت ارائه وارد مخرج نمی‌شوند.</p>
        <p>نمره از آخرین کارنامهٔ منتشرشده با همین نسخهٔ کلید است. «در انتظار نمره» یعنی پاسخ ثبت شده، اما نمرهٔ منتشرشدهٔ هم‌نسخه ندارد. برای نمایش درصد، حداقل {fa(d.minimum, 0)} مشاهده لازم است؛ این حداقل به‌تنهایی نشانهٔ اعتبار آماری نیست.</p>
      </div>
    </details>

    <ol className="av-questions" start={base + 1}>
      {d.questions.map((q, index) => {
        const manual = MANUAL.includes(q.kind), insufficient = q.observed < d.minimum;
        const pct = pctOf(q), level = difficulty(pct);
        const status = insufficient ? "دادهٔ ناکافی" : manual ? (q.meanPercent === null ? "نمرهٔ منتشرشدهٔ ناکافی" : "قابل محاسبه") : q.pending ? "انتشار نمره ناتمام" : "قابل محاسبه";
        const coverage = d.submitted ? (q.observed / d.submitted) * 100 : null;
        return (
          <li key={q.id} id={`av-q-${q.id}`} className="av-question-anchor">
            <article className="av-card av-question">
              <header className="av-q-head">
                <span className={`av-q-num av-heat-${level}`} aria-hidden="true">{fa(base + index + 1, 0)}</span>
                <div className="av-q-title">
                  <p className="av-meta">سؤال {fa(base + index + 1, 0)} · {fa(q.points100 / 100, 2)} نمره · نسخهٔ سؤال {fa(q.version, 0)}</p>
                  <h2>{q.prompt}</h2>
                </div>
                <span className={`av-chip av-chip-${level}`}>{pct === null ? status : difficultyLabel[level]}</span>
              </header>

              <div className="av-q-main">
                <div className="av-q-score">
                  <Donut value={pct} label={pct === null ? "—" : `${fa(pct, 0)}٪`}
                    sub={manual ? "میانگین نمره" : "پاسخ کامل"}
                    tone={level === "hard" ? "magenta" : level === "medium" ? "blue" : "purple"} size={104} />
                  {pct === null && <small className="av-note">قابل محاسبه نیست</small>}
                </div>
                <div className="av-q-stats">
                  {!manual && q.evaluated > 0 && (
                    <StackBar ariaLabel={`نتیجهٔ سؤال ${fa(base + index + 1, 0)}: نمرهٔ کامل ${fa(q.correct, 0)}، جزئی ${fa(q.partial, 0)}، صفر یا منفی ${fa(q.wrong, 0)}`}
                      segments={[
                        { label: "نمرهٔ کامل", value: q.correct, tone: "full" },
                        { label: "جزئی", value: q.partial, tone: "partial" },
                        { label: "صفر/منفی", value: q.wrong, tone: "zero" },
                      ]} />
                  )}
                  <dl className="av-mini-kpis av-mini-kpis-4">
                    <div><dt>پاسخ‌داده</dt><dd>{fa(q.answered, 0)}</dd></div>
                    <div><dt>سفید</dt><dd>{fa(q.blank, 0)}</dd></div>
                    <div><dt>نمرهٔ منتشرشده</dt><dd>{fa(q.evaluated, 0)}</dd></div>
                    <div><dt>در انتظار نمره</dt><dd>{fa(q.pending, 0)}</dd></div>
                  </dl>
                  <div className="av-coverage">
                    <span>پوشش ارائه <b>{fa(q.observed, 0)}</b> از {fa(d.submitted, 0)} هنرجو{q.excluded > 0 && <> · {fa(q.excluded, 0)} بدون ثبت ارائه</>}</span>
                    <span className="av-meter" aria-hidden="true">
                      <span style={{ inlineSize: `${coverage === null ? 0 : clampPct(coverage)}%` }} />
                    </span>
                  </div>
                  {insufficient && <p className="av-note">کمتر از {fa(d.minimum, 0)} ارائهٔ ثبت‌شده دارد؛ از مقایسهٔ درصدی آن نتیجه‌گیری نکنید.</p>}
                  {manual && q.evaluated < d.minimum && !insufficient && <p className="av-note">برای میانگین، حداقل {fa(d.minimum, 0)} نمرهٔ منتشرشده لازم است.</p>}
                </div>
              </div>

              <Discrimination data={q.discrimination} minimum={d.reliability.minimum} />
              <RubricAnalysis question={q} minimum={d.minimum} />
              <OptionDistribution question={q} minimum={d.minimum} />
            </article>
          </li>
        );
      })}
    </ol>
    <PageLinks page={d.page} total={d.total} size={d.pageSize} label="صفحه‌بندی تحلیل سؤال‌ها" href={(page) => root + "/" + exam + "?" + new URLSearchParams({ page: String(page), keyVersion: String(d.keyVersion) })} />
  </section>;
}
