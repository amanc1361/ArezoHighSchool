import Link from "next/link";
import type { components } from "../../../../../../../features/identity/schema";
import { analysisData } from "../../../../../../../features/analysis/server";
import { Donut, fa, clampPct } from "../../../../../../../features/analysis/Visuals";
import { PageHeader } from "../../../../../../../features/workspace/PageHeader";
import { PageLinks } from "../../../../../../../components/navigation/PageLinks";
import "../../../../../../../features/analysis/analysis.css";
import "../../../../../../../features/analysis/comparison.css";
export const metadata = { title: "مقایسهٔ گروه‌های آزمون | آرزو" };
export default async function Groups({ params, searchParams }: { params: Promise<{ center: string; exam: string }>; searchParams: Promise<{ page?: string; keyVersion?: string }> }) {
  const { center, exam } = await params, query = await searchParams;
  const root = `/workspace/${encodeURIComponent(center)}/analysis/${encodeURIComponent(exam)}`;
  const { data: d, error } = await analysisData<components["schemas"]["GroupComparison"]>(center, `/${encodeURIComponent(exam)}/groups?` + new URLSearchParams(query));
  if (!d) return <section className="stack comparison"><PageHeader title="مقایسهٔ گروه‌ها" back={{ href: root, label: "تحلیل آزمون" }} /><p role="alert" className="av-alert">{error}</p></section>;

  const means = d.items.map((g) => g.meanPercent).filter((m): m is number => m !== null);
  const best = means.length ? Math.max(...means) : null;
  const groupedRate = d.submitted ? (d.snapshotted / d.submitted) * 100 : null;

  return <section className="comparison stack">
    <PageHeader title="مقایسهٔ گروه‌ها" description={d.title} back={{ href: root + "?keyVersion=" + d.keyVersion, label: "تحلیل آزمون" }} />

    <div className="av-toolbar">
      <nav className="av-tabs" aria-label="گزارش‌های این آزمون">
        <Link className="av-tab" href={root + "?keyVersion=" + d.keyVersion}>تحلیل سؤال‌ها</Link>
        <span className="av-tab is-current" aria-current="page">مقایسهٔ گروه‌ها</span>
        <Link className="av-tab" href={root + "/ranking?keyVersion=" + d.keyVersion}>رتبه‌های مشترک</Link>
      </nav>
      <form className="av-keyform" action={root + "/groups"}>
        <label htmlFor="comparison-key">نسخهٔ کلید</label>
        <select id="comparison-key" name="keyVersion" defaultValue={d.keyVersion}>
          {d.keyVersions.map((v) => <option key={v} value={v}>{v === 0 ? "کلید اولیه" : "نسخهٔ " + fa(v, 0)}</option>)}
        </select>
        <button type="submit">نمایش</button>
      </form>
    </div>

    <div className={`av-kpis ${best !== null ? "" : "av-kpis-4"}`}>
      <div className="av-kpi av-kpi-hero">
        <Donut value={groupedRate} label={groupedRate === null ? "—" : `${fa(groupedRate, 0)}٪`} sub="با سابقهٔ گروه" tone="yellow" size={92} />
        <div className="av-kpi-hero-text">
          <strong>{fa(d.snapshotted, 0)} <small>از {fa(d.submitted, 0)}</small></strong>
          <span>تحویل‌دهنده با سابقهٔ گروه</span>
        </div>
      </div>
      <div className="av-kpi"><span>تحویل‌دهنده</span><strong>{fa(d.submitted, 0)}</strong></div>
      <div className="av-kpi"><span>بدون سابقهٔ معتبر</span><strong>{fa(d.unknown, 0)}</strong></div>
      <div className="av-kpi"><span>گروه در این صفحه</span><strong>{fa(d.items.length, 0)}</strong><small>از {fa(d.total, 0)} ردیف</small></div>
      {best !== null && <div className="av-kpi av-kpi-best"><span>بالاترین میانگین</span><strong>{fa(best)}٪</strong></div>}
    </div>

    {(d.unknown > 0 || d.overlapping > 0) && (
      <div className="av-notes-row">
        {d.unknown > 0 && <p className="av-note-chip">{fa(d.unknown, 0)} هنرجو خارج از دسته‌بندی گروه‌هاست؛ گروه تلاش‌های قدیمی از عضویت امروز حدس زده نمی‌شود.</p>}
        {d.overlapping > 0 && <p className="av-note-chip">{fa(d.overlapping, 0)} هنرجو عضو چند گروه بوده و در هر گروه شمرده می‌شود؛ جمع ردیف‌ها لزوماً برابر تعداد هنرجویان نیست.</p>}
      </div>
    )}

    {!d.items.length ? (
      <div className="av-card av-empty">
        <h2>{d.submitted ? "سابقهٔ گروه برای این تلاش‌ها موجود نیست" : "هنوز داده‌ای برای مقایسه وجود ندارد"}</h2>
        <p>گروه در شروع تلاش‌های جدید ثبت می‌شود. پس از تحویل و انتشار کارنامه، مقایسه از همین‌جا در دسترس خواهد بود؛ سوابق قبلی بازسازی نمی‌شوند.</p>
        <Link className="av-btn-link" href={root}>بازگشت به تحلیل آزمون</Link>
      </div>
    ) : (
      <section className="av-card" aria-labelledby="av-groups-title">
        <header className="av-card-head">
          <h2 id="av-groups-title">میانگین هر گروه</h2>
          <span className="av-chip">حداقل {fa(d.minimum, 0)} کارنامه برای میانگین</span>
        </header>
        <ul className="av-groups">
          {d.items.map((group) => {
            const isBest = best !== null && group.meanPercent === best;
            const coverage = group.participants ? (group.released / group.participants) * 100 : 0;
            const spread = group.meanPercent !== null && group.stdDevPercent !== null
              ? { from: clampPct(group.meanPercent - group.stdDevPercent), to: clampPct(group.meanPercent + group.stdDevPercent) }
              : null;
            return (
              <li key={group.id} className={`av-group${isBest ? " is-best" : ""}`}>
                <div className="av-group-head">
                  <h3>
                    {group.ungrouped ? "بدون گروه در زمان شروع" : group.title}
                    {group.variant > 0 && <small>سابقهٔ هم‌نام {fa(group.variant, 0)}</small>}
                  </h3>
                  {isBest && <span className="av-chip av-chip-best">بالاترین میانگین</span>}
                  <strong className="av-group-mean">
                    {group.meanPercent === null ? <span className="av-insufficient">دادهٔ ناکافی</span> : <>{fa(group.meanPercent)}٪</>}
                  </strong>
                </div>
                <div className="av-group-bar" role="img"
                  aria-label={group.meanPercent === null
                    ? `${group.ungrouped ? "بدون گروه" : group.title}: میانگین قابل محاسبه نیست`
                    : `${group.ungrouped ? "بدون گروه" : group.title}: میانگین ${fa(group.meanPercent)} درصد${group.stdDevPercent === null ? "" : `، انحراف معیار ${fa(group.stdDevPercent)} واحد درصد`}`}>
                  {spread && <span className="av-group-spread" style={{ insetInlineStart: `${spread.from}%`, inlineSize: `${Math.max(1, spread.to - spread.from)}%` }} title="بازهٔ میانگین ± انحراف معیار" />}
                  {group.meanPercent !== null && <span className="av-group-fill" style={{ inlineSize: `${clampPct(group.meanPercent)}%` }} />}
                </div>
                <div className="av-group-meta">
                  <span>تحویل‌دهنده <b>{fa(group.participants, 0)}</b></span>
                  <span>کارنامهٔ معتبر <b>{fa(group.released, 0)}</b> از {fa(group.participants, 0)}</span>
                  <span>انحراف معیار <b>{group.stdDevPercent === null ? "—" : fa(group.stdDevPercent)}</b></span>
                  {group.pending > 0 && <span>بدون کارنامهٔ کامل <b>{fa(group.pending, 0)}</b></span>}
                  <span className="av-group-coverage" title="پوشش کارنامهٔ معتبر">
                    <span className="av-meter" aria-hidden="true"><span style={{ inlineSize: `${clampPct(coverage)}%` }} /></span>
                    {fa(coverage, 0)}٪ پوشش
                  </span>
                </div>
                {group.released < d.minimum && (
                  <p className="av-note">برای میانگین و پراکندگی، حداقل {fa(d.minimum, 0)} کارنامهٔ معتبر لازم است.</p>
                )}
              </li>
            );
          })}
        </ul>
        <p className="av-note">ترتیب بر پایهٔ نام گروه است. نوار روشن دور میانگین، بازهٔ ± انحراف معیار را نشان می‌دهد. نام و عضویت، همانِ زمان شروع تلاش است و با تغییر امروز عوض نمی‌شود.</p>
      </section>
    )}

    <PageLinks page={d.page} total={d.total} size={d.pageSize} label="صفحه‌بندی مقایسهٔ گروه‌ها" href={(page) => root + "/groups?" + new URLSearchParams({ page: String(page), keyVersion: String(d.keyVersion) })} />

    <details className="av-details comparison-method">
      <summary>روش مقایسه و حدود خواندن نتیجه</summary>
      <div>
        <p>مبنای هر هنرجو، آخرین تلاش تحویل‌شدهٔ اوست. تلاش‌های دارای سابقهٔ معتبر، حتی بدون عضویت در گروه، قابل دسته‌بندی‌اند. عنوان‌های متفاوتِ ثبت‌شده در گذشته جدا نمایش داده می‌شوند. هیچ عضویت یا نام گروهی از وضعیت امروز جایگزین گذشته نمی‌شود.</p>
        <p>فقط آخرین کارنامهٔ کامل و منتشرشده با نسخهٔ کلید انتخابی، مجموعه و نسخهٔ سؤال‌های یکسان، بارم‌های مطابق و مجموع سازگار وارد میانگین می‌شود. ثبت ارائهٔ تک‌تک سؤال‌ها شرط میانگین نمرهٔ کل این بخش نیست.</p>
        <p>میانگین از نمرهٔ کل تقسیم بر بارم کل به دست می‌آید؛ انحراف معیار نمونه، پراکندگی همین نمرات نسبی را توصیف می‌کند. بارم‌ها و نمرات منفی تغییر داده نمی‌شوند. حداقل تعداد این بخش تضمین دقت آماری نیست.</p>
        <p>این مقایسه توصیفی است؛ رتبه، آزمون معناداری یا حکم دربارهٔ اثر روش تدریس تولید نمی‌کند. اعضای مشترک و پوشش متفاوت کارنامه‌ها را هنگام خواندن تفاوت‌ها در نظر بگیرید.</p>
      </div>
    </details>
  </section>;
}
