import Link from "next/link";
import type { components } from "../../../../../../../features/identity/schema";
import { analysisData } from "../../../../../../../features/analysis/server";
import { Donut, fa, clampPct } from "../../../../../../../features/analysis/Visuals";
import { PageHeader } from "../../../../../../../features/workspace/PageHeader";
import { PageLinks } from "../../../../../../../components/navigation/PageLinks";
import "../../../../../../../features/analysis/analysis.css";
import "../../../../../../../features/analysis/ranking.css";
export const metadata = { title: "رتبه‌های مشترک آزمون | آرزو" };
export default async function Ranking({ params, searchParams }: { params: Promise<{ center: string; exam: string }>; searchParams: Promise<{ page?: string; keyVersion?: string }> }) {
  const { center, exam } = await params, query = await searchParams;
  const root = `/workspace/${encodeURIComponent(center)}/analysis/${encodeURIComponent(exam)}`;
  const { data: d, error } = await analysisData<components["schemas"]["ExamRanking"]>(center, `/${encodeURIComponent(exam)}/ranking?` + new URLSearchParams(query));
  if (!d) return <section className="stack ranking"><PageHeader title="رتبه‌های مشترک" back={{ href: root, label: "تحلیل آزمون" }} /><p role="alert" className="av-alert">{error}</p><Link className="av-btn-link" href={root + "/ranking"}>بازخوانی رتبه‌ها</Link></section>;
  const stamp = new Intl.DateTimeFormat("fa-IR", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Tehran" }).format(new Date(d.asOf));
  const eligibleRate = d.submitted ? (d.eligible / d.submitted) * 100 : null;
  const podium = d.page === 1 ? d.items.filter((t) => t.rank <= 3).slice(0, 3) : [];
  const maxCount = Math.max(1, ...d.items.map((t) => t.count));

  return <section className="stack ranking">
    <PageHeader title="رتبه‌های مشترک" description={d.title} back={{ href: root + "?keyVersion=" + d.keyVersion, label: "تحلیل آزمون" }} />

    <div className="av-toolbar">
      <nav className="av-tabs" aria-label="گزارش‌های این آزمون">
        <Link className="av-tab" href={root + "?keyVersion=" + d.keyVersion}>تحلیل سؤال‌ها</Link>
        <Link className="av-tab" href={root + "/groups?keyVersion=" + d.keyVersion}>مقایسهٔ گروه‌ها</Link>
        <span className="av-tab is-current" aria-current="page">رتبه‌های مشترک</span>
      </nav>
      <form className="av-keyform" action={root + "/ranking"}>
        <label htmlFor="ranking-key">نسخهٔ کلید</label>
        <select id="ranking-key" name="keyVersion" defaultValue={d.keyVersion} aria-describedby="ranking-key-help">
          {d.keyVersions.map((v) => <option key={v} value={v}>{v === 0 ? "کلید اولیه" : "نسخهٔ " + fa(v, 0)}</option>)}
        </select>
        <button type="submit">نمایش</button>
        <span id="ranking-key-help" className="av-visually-hidden">هر بار، کارنامه‌ها فقط با همین نسخهٔ کلید مقایسه می‌شوند.</span>
      </form>
    </div>

    <div className="av-kpis av-kpis-4">
      <div className="av-kpi av-kpi-hero">
        <Donut value={eligibleRate} label={eligibleRate === null ? "—" : `${fa(eligibleRate, 0)}٪`} sub="داخل رتبه‌بندی" tone="yellow" size={92} />
        <div className="av-kpi-hero-text">
          <strong>{fa(d.eligible, 0)} <small>از {fa(d.submitted, 0)}</small></strong>
          <span>کارنامهٔ معتبر هم‌کلید</span>
          <small>وضعیت در <time dateTime={d.asOf}>{stamp}</time> · تهران</small>
        </div>
      </div>
      <div className="av-kpi"><span>تحویل‌دهنده</span><strong>{fa(d.submitted, 0)}</strong></div>
      <div className="av-kpi"><span>داخل رتبه‌بندی</span><strong>{fa(d.eligible, 0)}</strong></div>
      <div className="av-kpi"><span>بدون کارنامهٔ معتبر</span><strong>{fa(d.excluded, 0)}</strong></div>
    </div>

    {d.provisional && (
      <p className="av-alert"><strong>رتبه‌ها موقت‌اند.</strong> {fa(d.excluded, 0)} هنرجو هنوز کارنامهٔ کامل و معتبر با این کلید ندارد؛ با تحویل یا انتشار تازه، رتبه‌ها ممکن است تغییر کنند.</p>
    )}

    {d.eligible < d.minimum ? (
      <section className="av-card av-empty">
        <h2>{d.submitted === 0 ? "هنوز تلاشی تحویل نشده است" : "هنوز کارنامهٔ کافی برای نمایش رتبه‌ها نداریم"}</h2>
        <p>برای نمایش رتبه‌ها حداقل {fa(d.minimum, 0)} کارنامهٔ معتبر لازم است؛ اکنون {fa(d.eligible, 0)} مورد موجود است. نتیجهٔ منتشرنشده، صفر محسوب نمی‌شود.</p>
        <span className="av-meter av-empty-meter" aria-hidden="true">
          <span style={{ inlineSize: `${clampPct((d.eligible / Math.max(1, d.minimum)) * 100)}%` }} />
        </span>
        <Link className="av-btn-link" href={root + "?keyVersion=" + d.keyVersion}>مشاهدهٔ پوشش و تحلیل آزمون</Link>
      </section>
    ) : (
      <>
        {podium.length > 0 && (
          <section className="av-card av-podium-card" aria-labelledby="av-podium-title">
            <header className="av-card-head">
              <h2 id="av-podium-title">بالاترین رتبه‌ها</h2>
              <span className="av-chip">از {fa(d.eligible, 0)} کارنامهٔ معتبر</span>
            </header>
            <ol className="av-podium">
              {podium.map((t) => (
                <li key={t.rank} className={`av-podium-step av-podium-${t.rank}`}>
                  <span className="av-podium-medal" aria-hidden="true">{fa(t.rank, 0)}</span>
                  <strong className="av-podium-pct">{fa(t.percent, 2)}٪</strong>
                  <span className="av-podium-count">{fa(t.count, 0)} هنرجو{t.count > 1 ? " · رتبهٔ مشترک" : ""}</span>
                  <span className="av-podium-block" aria-hidden="true" />
                </li>
              ))}
            </ol>
          </section>
        )}

        <section aria-labelledby="ranking-table-title" className="av-card ranking-results">
          <header className="av-card-head">
            <h2 id="ranking-table-title">جدول رتبه‌ها</h2>
            <span className="av-chip">هم‌نمره‌ها رتبهٔ مشترک دارند</span>
          </header>
          <table className="av-rank-table">
            <caption className="av-visually-hidden">رتبه‌ها بر پایهٔ نمرهٔ نسبی؛ هر ردیف یک نمرهٔ متمایز است.</caption>
            <thead><tr><th scope="col">رتبه</th><th scope="col">نمرهٔ نسبی</th><th scope="col">تعداد هنرجو</th></tr></thead>
            <tbody>
              {d.items.map((t) => (
                <tr key={t.rank} className={t.rank <= 3 ? "is-top" : undefined}>
                  <th scope="row" data-label="رتبه">
                    <span className={`av-rank-badge${t.rank <= 3 ? ` av-rank-${t.rank}` : ""}`}>{fa(t.rank, 0)}</span>
                    {t.count > 1 && <small>مشترک</small>}
                  </th>
                  <td data-label="نمرهٔ نسبی">
                    <span className="av-rank-pct"><bdi dir="ltr">{fa(t.percent, 2)}٪</bdi></span>
                    <span className="av-meter av-rank-meter" aria-hidden="true">
                      <span style={{ inlineSize: `${clampPct(t.percent)}%` }} />
                    </span>
                  </td>
                  <td data-label="تعداد هنرجو">
                    <span className="av-rank-count">{fa(t.count, 0)}</span>
                    <span className="av-rank-dots" aria-hidden="true">
                      <span style={{ inlineSize: `${(t.count / maxCount) * 100}%` }} />
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <PageLinks page={d.page} total={d.total} size={d.pageSize} label="صفحه‌بندی رتبه‌های مشترک" href={(page) => root + "/ranking?" + new URLSearchParams({ page: String(page), keyVersion: String(d.keyVersion) })} />
        </section>
      </>
    )}

    <details className="av-details ranking-method">
      <summary>روش رتبه‌بندی و حدود استفاده</summary>
      <div>
        <p>هر هنرجو یک بار شمرده می‌شود؛ آخرین تلاش تحویل‌شده مبناست و فقط کارنامهٔ کامل، معتبر و منتشرشده با کلید انتخابی وارد رتبه‌بندی می‌شود. رتبه برابر است با یک به‌علاوهٔ تعداد هنرجویانی که نمرهٔ نسبیِ بالاتری دارند. مثلاً دو نفر با بالاترین نمره، هر دو رتبهٔ ۱ می‌گیرند و نفر بعد رتبهٔ ۳. مقایسه با نسبت دقیق نمره به بارم انجام می‌شود؛ گرد کردن نمایش، تساوی نمی‌سازد. ممکن است درصدهای ظاهراً برابر، رتبهٔ متفاوت داشته باشند.</p>
        <p>تلاش فعال بعدی، تحویل قبلی را کنار نمی‌زند. اگر آخرین تحویل کارنامهٔ معتبر نداشته باشد، کارنامهٔ تلاش قدیمی جای آن انتخاب نمی‌شود. سیاست «بهترین/آخرین نتیجه» در صفحهٔ شخصی هنرجو، جمعیت این تحلیل را تغییر نمی‌دهد.</p>
        <p>کارنامه باید با مجموعه و نسخهٔ سؤال‌ها، بارم هر سؤال و مجموع فرم ثابت سازگار باشد؛ ثبت ارائهٔ تک‌تک سؤال‌ها شرط این مقایسهٔ نمرهٔ کل نیست. نمرهٔ صفر، منفی و بالاتر از صد درصد حفظ می‌شود. کارنامهٔ قدیمیِ همان کلید و سوابق کلیدهای قبلی بازنویسی نمی‌شوند.</p>
        <p>جمعیت شامل تمام هنرجویان دارای تحویل در همین آزمون است؛ عضویت امروز کلاس، رشته یا گروه، گذشته را بازتعریف نمی‌کند. این جدول نام و شناسهٔ هنرجو نشان نمی‌دهد و رتبهٔ کل مدرسه یا معدل رسمی نیست. حداقل {fa(d.minimum, 0)} کارنامه، شرط اجرایی نمایش است؛ تضمین اعتبار آماری یا ناشناس‌ماندن افراد نیست.</p>
        <p>این گزارش از وضعیت جاری و یک خواندن سازگار محاسبه می‌شود؛ بایگانی رتبهٔ قطعی در زمان انتشار نیست. با تحویل تازه، انتشار مجدد یا تغییر نسخهٔ کلید، جمعیت و رتبه‌ها ممکن است تغییر کنند؛ حتی اگر اکنون مورد کنارگذاشته‌شده‌ای وجود نداشته باشد.</p>
      </div>
    </details>
  </section>;
}
