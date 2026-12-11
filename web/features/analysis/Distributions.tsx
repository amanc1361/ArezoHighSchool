import {Chart} from "../charts/Chart";
import type { components } from "../identity/schema";
const number = (n: number) => n.toLocaleString("fa", { maximumFractionDigits: 1 });
type Row = { id: string; label: string; count: number; percent: number | null };
function DistributionTable({ caption, label, rows }: { caption: string; label: string; rows: Row[] }) {
 return <table className="analysis-distribution-table"><caption>{caption}</caption><thead><tr><th scope="col">{label}</th><th scope="col">تعداد</th><th scope="col">درصد</th></tr></thead><tbody>{rows.map(row => <tr key={row.id}><th scope="row">{row.label}</th><td>{number(row.count)}</td><td>{row.percent === null ? <span className="analysis-hint">دادهٔ ناکافی</span> : <div className="analysis-proportion"><span>{number(row.percent)}٪</span><span className="analysis-bar" aria-hidden="true"><span style={{ inlineSize: Math.min(100, Math.max(0, row.percent)) + "%" }} /></span></div>}</td></tr>)}</tbody></table>;
}
const bands: Record<string, string> = {
 "negative": "کمتر از صفر",
 "zero-to-25": "از صفر تا کمتر از ۲۵٪",
 "25-to-50": "از ۲۵ تا کمتر از ۵۰٪",
 "50-to-75": "از ۵۰ تا کمتر از ۷۵٪",
 "75-to-100": "از ۷۵ تا ۱۰۰٪",
 "above-100": "بیشتر از ۱۰۰٪",
};
export function ScoreDistribution({ data, minimum }: { data: components["schemas"]["ScoreDistribution"]; minimum: number }) {
 return <section className="analysis-score-distribution"><h2>توزیع نمرهٔ کل</h2><p>مبنای این بخش، آخرین کارنامهٔ کامل و منتشرشده با نسخهٔ کلید انتخابی برای هر هنرجو است؛ ثبت ارائهٔ تک‌تک سؤال‌ها شرط ورود به این توزیع نیست.</p>
 <dl className="analysis-score-summary"><div><dt>کارنامهٔ قابل محاسبه</dt><dd>{number(data.released)}</dd></div><div><dt>بدون کارنامهٔ کامل هم‌نسخه</dt><dd>{number(data.pending)}</dd></div><div><dt>میانگین نسبی نمره</dt><dd>{data.meanPercent === null ? "دادهٔ ناکافی" : number(data.meanPercent) + "٪"}</dd></div></dl>
 <Chart title="نمودار توزیع تعداد کارنامه‌ها" description="هر ستون تعداد کارنامه‌های معتبر در یک بازهٔ نمرهٔ نسبی است؛ جدول زیر نمودار، مرز دقیق بازه‌ها را نشان می‌دهد." points={data.bands.map(b=>({id:b.id,label:bands[b.id]??b.id,value:b.count,count:b.count}))} unit="" kind="bar"/>
 <DistributionTable caption="بازه‌های نمرهٔ نسبی؛ نمرهٔ کل تقسیم بر بارم کل" label="بازهٔ نمره" rows={data.bands.map(b => ({ ...b, label: bands[b.id] ?? b.id }))} />
 <p className="analysis-hint">درصد هر بازه از {number(data.released)} کارنامهٔ قابل محاسبه است؛ موارد فاقد کارنامهٔ کامل خارج از مخرج‌اند. درصد و میانگین فقط با حداقل {number(minimum)} کارنامه نمایش داده می‌شوند.</p>
 </section>;
}
export function OptionDistribution({ question, minimum }: { question: components["schemas"]["QuestionAnalysis"]; minimum: number }) {
 if (!question.options.length) return null;
 return <section className="analysis-option-distribution"><h3>توزیع انتخاب گزینه‌ها</h3>
 <DistributionTable caption={"گزینه‌های همین نسخهٔ سؤال؛ مخرج " + number(question.observed) + " ارائهٔ ثبت‌شده"} label="گزینه" rows={question.options.map(o => ({ ...o, label: o.text }))} />
 <p className="analysis-hint">{question.kind === "multiple_choice" ? "هر هنرجو می‌تواند چند گزینه انتخاب کند؛ مجموع درصدها ممکن است از ۱۰۰ بیشتر شود. " : "هر پاسخ، حداکثر در یک گزینه شمرده می‌شود. "}پاسخ سفید در مخرج ارائه باقی می‌ماند؛ ارائه‌نشده‌ها خارج از مخرج‌اند. درصد با کمتر از {number(minimum)} ارائه نمایش داده نمی‌شود.</p>
 </section>;
}
