import type { components } from "../identity/schema";
import { Donut, fa, clampPct } from "./Visuals";

const bands: Record<string, { short: string; full: string }> = {
  "negative": { short: "منفی", full: "کمتر از صفر" },
  "zero-to-25": { short: "۰–۲۵٪", full: "از صفر تا کمتر از ۲۵٪" },
  "25-to-50": { short: "۲۵–۵۰٪", full: "از ۲۵ تا کمتر از ۵۰٪" },
  "50-to-75": { short: "۵۰–۷۵٪", full: "از ۵۰ تا کمتر از ۷۵٪" },
  "75-to-100": { short: "۷۵–۱۰۰٪", full: "از ۷۵ تا ۱۰۰٪" },
  "above-100": { short: "+۱۰۰٪", full: "بیشتر از ۱۰۰٪" },
};
const bandTone = ["av-hist-blue", "av-hist-blue", "av-hist-magenta", "av-hist-magenta", "av-hist-purple", "av-hist-yellow"];

export function ScoreDistribution({ data, minimum }: { data: components["schemas"]["ScoreDistribution"]; minimum: number }) {
  const max = Math.max(1, ...data.bands.map((b) => b.count));
  const top = data.bands.reduce((a, b) => (b.count > (a?.count ?? -1) ? b : a), data.bands[0]);
  return (
    <section className="av-card analysis-score-distribution" aria-labelledby="av-score-title">
      <header className="av-card-head">
        <h2 id="av-score-title">توزیع نمره‌ها</h2>
        <span className="av-chip">{fa(data.released, 0)} کارنامهٔ معتبر</span>
      </header>
      <div className="av-score-layout">
        <div className="av-score-side">
          <Donut value={data.meanPercent}
            label={data.meanPercent === null ? "—" : `${fa(data.meanPercent)}٪`}
            sub="میانگین نمره" tone="purple" size={118} />
          <dl className="av-mini-kpis">
            <div><dt>کارنامهٔ معتبر</dt><dd>{fa(data.released, 0)}</dd></div>
            <div><dt>بدون کارنامهٔ کامل</dt><dd>{fa(data.pending, 0)}</dd></div>
          </dl>
          {data.meanPercent === null && (
            <p className="av-note">میانگین با حداقل {fa(minimum, 0)} کارنامه نمایش داده می‌شود.</p>
          )}
        </div>
        <div className="av-hist" role="img"
          aria-label={"نمودار توزیع نمره: " + data.bands.map((b) => `${bands[b.id]?.full ?? b.id}: ${fa(b.count, 0)} کارنامه`).join("، ")}>
          {data.bands.map((b, i) => (
            <div key={b.id} className={`av-hist-col${top && b.id === top.id && b.count > 0 ? " is-top" : ""}`}
              title={`${bands[b.id]?.full ?? b.id}: ${fa(b.count, 0)} کارنامه${b.percent === null ? "" : ` (${fa(b.percent)}٪)`}`}>
              <span className="av-hist-count">{b.count ? fa(b.count, 0) : ""}</span>
              <span className="av-hist-track">
                <span className={`av-hist-bar ${bandTone[i % bandTone.length]}`}
                  style={{ blockSize: `${Math.max(b.count ? 6 : 0, (b.count / max) * 100)}%` }} />
              </span>
              <span className="av-hist-label">{bands[b.id]?.short ?? b.id}</span>
              <span className="av-hist-pct">{b.percent === null ? "—" : `${fa(b.percent)}٪`}</span>
            </div>
          ))}
        </div>
      </div>
      <details className="av-details">
        <summary>مبنای محاسبه و جدول دقیق</summary>
        <div>
          <p>مبنا، آخرین کارنامهٔ کامل و منتشرشده با نسخهٔ کلید انتخابی برای هر هنرجوست؛ ثبت ارائهٔ تک‌تک سؤال‌ها شرط ورود نیست. درصد هر بازه از {fa(data.released, 0)} کارنامهٔ معتبر است و موارد فاقد کارنامهٔ کامل خارج از مخرج‌اند. درصد و میانگین فقط با حداقل {fa(minimum, 0)} کارنامه نمایش داده می‌شوند.</p>
          <table className="analysis-distribution-table">
            <caption>بازه‌های نمرهٔ نسبی؛ نمرهٔ کل تقسیم بر بارم کل</caption>
            <thead><tr><th scope="col">بازهٔ نمره</th><th scope="col">تعداد</th><th scope="col">درصد</th></tr></thead>
            <tbody>{data.bands.map((b) => (
              <tr key={b.id}><th scope="row" data-label="بازهٔ نمره">{bands[b.id]?.full ?? b.id}</th><td data-label="تعداد">{fa(b.count, 0)}</td>
                <td data-label="درصد">{b.percent === null ? "دادهٔ ناکافی" : `${fa(b.percent)}٪`}</td></tr>
            ))}</tbody>
          </table>
        </div>
      </details>
    </section>
  );
}

export function OptionDistribution({ question, minimum }: { question: components["schemas"]["QuestionAnalysis"]; minimum: number }) {
  if (!question.options.length) return null;
  const max = Math.max(1, ...question.options.map((o) => o.count));
  return (
    <section className="av-sub analysis-option-distribution" aria-label="توزیع انتخاب گزینه‌ها">
      <h3>گزینه‌ها <small>از {fa(question.observed, 0)} ارائهٔ ثبت‌شده</small></h3>
      <ul className="av-options">
        {question.options.map((o) => (
          <li key={o.id} className={o.count === max && o.count > 0 ? "is-top" : undefined}>
            <span className="av-option-text" title={o.text}>{o.text}</span>
            <span className="av-option-track" aria-hidden="true">
              <span style={{ inlineSize: `${(o.count / max) * 100}%` }} />
            </span>
            <span className="av-option-num">
              <b>{fa(o.count, 0)}</b>
              <small>{o.percent === null ? "دادهٔ ناکافی" : `${fa(clampPct(o.percent))}٪`}</small>
            </span>
          </li>
        ))}
      </ul>
      <p className="av-note">
        {question.kind === "multiple_choice"
          ? "انتخاب چندگزینه‌ای است؛ مجموع درصدها ممکن است از ۱۰۰ بیشتر شود."
          : "هر پاسخ حداکثر در یک گزینه شمرده می‌شود."}
        {" "}سفید در مخرج می‌ماند؛ درصد با کمتر از {fa(minimum, 0)} ارائه نمایش داده نمی‌شود.
      </p>
    </section>
  );
}
