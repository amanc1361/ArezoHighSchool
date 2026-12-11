import Link from "next/link";
import { Reliability, Discrimination } from "../../../../../../features/analysis/Psychometrics";
import { RubricAnalysis } from "../../../../../../features/analysis/RubricAnalysis";
import { ScoreDistribution, OptionDistribution } from "../../../../../../features/analysis/Distributions";
import type { components } from "../../../../../../features/identity/schema";
import { analysisData } from "../../../../../../features/analysis/server";
import { PageHeader } from "../../../../../../features/workspace/PageHeader";
import { PageLinks } from "../../../../../../components/navigation/PageLinks";
import "../../../../../../features/analysis/analysis.css";
export const metadata = { title: "تحلیل سؤال‌های آزمون | آرزو" };
const number = (n: number) => n.toLocaleString("fa", { maximumFractionDigits: 1 });
export default async function Analysis({ params, searchParams }: { params: Promise<{ center: string; exam: string }>; searchParams: Promise<{ page?: string; keyVersion?: string }> }) {
 const { center, exam } = await params, query = await searchParams, root = `/workspace/${encodeURIComponent(center)}/analysis`;
 const { data: d, error } = await analysisData<components["schemas"]["ExamAnalysis"]>(center, "/" + encodeURIComponent(exam) + "?" + new URLSearchParams(query));
 if (!d) return <section className="stack"><PageHeader title="تحلیل آزمون" back={{ href: root, label: "آزمون‌های قابل تحلیل" }} /><p role="alert">{error}</p></section>;
 return <section className="stack analysis"><PageHeader title={d.title} description="تحلیل سؤال‌ها · آخرین تلاش تحویل‌شدهٔ هر هنرجو" back={{ href: root, label: "آزمون‌های قابل تحلیل" }} />
 <nav className="analysis-related" aria-label="گزارش‌های این آزمون"><Link href={root + "/" + exam + "/groups?keyVersion=" + d.keyVersion}>مقایسهٔ گروه‌ها</Link><Link href={root + "/" + exam + "/ranking?keyVersion=" + d.keyVersion}>رتبه‌های مشترک</Link></nav>
 <dl className="analysis-overview">{[["هنرجوی شروع‌کننده", d.started], ["هنرجوی تحویل‌دهنده", d.submitted], ["تلاش در جریان", d.active], ["در انتظار ثبت انقضا", d.awaitingExpiry]].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{number(Number(value))}</dd></div>)}</dl>
 <div className="analysis-toolbar"><form action={root + "/" + exam}><label htmlFor="analysis-key">نسخهٔ کلید</label><select id="analysis-key" name="keyVersion" defaultValue={d.keyVersion}>{d.keyVersions.map(v => <option key={v} value={v}>{v === 0 ? "کلید اولیه" : "نسخهٔ " + number(v)}</option>)}</select><button type="submit">نمایش تحلیل</button></form><p>{number(d.repeatSubmissions)} تحویل تکراری از محاسبه کنار گذاشته شده است.</p></div>
 <aside className="analysis-method"><h2>مبنای خواندن این گزارش</h2><p>فقط ارائهٔ سؤال فعال از سرور ثبت می‌شود؛ ثبت ارائه به معنی تأیید خواندن سؤال نیست. سؤال‌های صرفاً موجود در پاسخ‌برگ و تلاش‌های قدیمیِ بدون ثبت ارائه وارد مخرج نمی‌شوند.</p><p>نمره از آخرین کارنامهٔ منتشرشده با همین نسخهٔ کلید است. «در انتظار نمره» یعنی پاسخ ثبت شده، اما نمرهٔ منتشرشدهٔ هم‌نسخه ندارد. برای نمایش درصد، حداقل {number(d.minimum)} مشاهده لازم است؛ این حداقل به‌تنهایی نشانهٔ اعتبار آماری نیست.</p></aside>
 {!d.submitted && <p className="analysis-empty">هنوز تلاشی تحویل نشده است. با تحویل پاسخ‌برگ‌ها، پوشش دادهٔ سؤال‌ها در این بخش مشخص می‌شود.</p>}
 <ScoreDistribution data={d.scores} minimum={d.minimum} />
 <Reliability data={d.reliability} />
 <ol className="analysis-questions" start={(d.page - 1) * d.pageSize + 1}>{d.questions.map((q, index) => {
 const manual = ["essay", "file", "artwork"].includes(q.kind), insufficient = q.observed < d.minimum;
 const status = insufficient ? "دادهٔ ناکافی" : manual ? (q.meanPercent === null ? "نمرهٔ منتشرشدهٔ ناکافی" : "دادهٔ قابل محاسبه") : q.pending ? "انتشار نمره ناتمام" : "دادهٔ قابل محاسبه";
 return <li key={q.id}><article className="analysis-question"><header><div><p className="analysis-meta">سؤال {number((d.page - 1) * d.pageSize + index + 1)} · نسخهٔ سؤال {number(q.version)} · {number(q.points100 / 100)} نمره</p><h2>{q.prompt}</h2></div><span className="analysis-status">{status}</span></header>
 <p className="analysis-coverage"><strong>{number(q.observed)}</strong> ارائهٔ ثبت‌شده از {number(d.submitted)} هنرجو · <strong>{number(q.excluded)}</strong> بدون ثبت ارائه، خارج از مخرج</p>
 <dl className="analysis-counts">{[["پاسخ‌داده", q.answered], ["سفید", q.blank], ["در انتظار نمره", q.pending], ["نمرهٔ منتشرشده", q.evaluated]].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{number(Number(value))}</dd></div>)}</dl>
 {!manual && <div className="analysis-outcomes"><span>نمرهٔ کامل: <b>{number(q.correct)}</b></span><span>نمرهٔ صفر یا منفی: <b>{number(q.wrong)}</b></span><span>نمرهٔ جزئی: <b>{number(q.partial)}</b></span></div>}
 <p className="analysis-rate">{manual ? "میانگین نمرهٔ ارزیابی‌شده" : "درصد پاسخ با نمرهٔ کامل"}: <strong>{(manual ? q.meanPercent : q.correctPercent) === null ? "قابل محاسبه نیست" : number((manual ? q.meanPercent : q.correctPercent)!) + "٪"}</strong></p>
 {insufficient && <p className="analysis-hint">این سؤال کمتر از {number(d.minimum)} ارائهٔ ثبت‌شده دارد؛ از مقایسهٔ درصدی آن نتیجه‌گیری نکنید.</p>}
 {manual && q.evaluated < d.minimum && !insufficient && <p className="analysis-hint">برای میانگین، حداقل {number(d.minimum)} نمرهٔ منتشرشده لازم است.</p>}
 <Discrimination data={q.discrimination} minimum={d.reliability.minimum} />
 <RubricAnalysis question={q} minimum={d.minimum} />
 <OptionDistribution question={q} minimum={d.minimum} />
 </article></li>;
 })}</ol>
 <PageLinks page={d.page} total={d.total} size={d.pageSize} label="صفحه‌بندی تحلیل سؤال‌ها" href={page => root + "/" + exam + "?" + new URLSearchParams({ page: String(page), keyVersion: String(d.keyVersion) })} />
 </section>;
}
