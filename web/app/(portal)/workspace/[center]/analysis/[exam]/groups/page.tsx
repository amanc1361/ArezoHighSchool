import {ComparisonBars} from "../../../../../../../features/charts/Chart";
import Link from "next/link";
import type { components } from "../../../../../../../features/identity/schema";
import { analysisData } from "../../../../../../../features/analysis/server";
import { PageHeader } from "../../../../../../../features/workspace/PageHeader";
import { PageLinks } from "../../../../../../../components/navigation/PageLinks";
import "../../../../../../../features/analysis/comparison.css";
export const metadata = { title: "مقایسهٔ گروه‌های آزمون | آرزو" };
const number = (n: number) => n.toLocaleString("fa", { maximumFractionDigits: 1 });
export default async function Groups({ params, searchParams }: { params: Promise<{ center: string; exam: string }>; searchParams: Promise<{ page?: string; keyVersion?: string }> }) {
 const { center, exam } = await params, query = await searchParams;
 const root = `/workspace/${encodeURIComponent(center)}/analysis/${encodeURIComponent(exam)}`;
 const { data: d, error } = await analysisData<components["schemas"]["GroupComparison"]>(center, `/${encodeURIComponent(exam)}/groups?` + new URLSearchParams(query));
 if (!d) return <section className="stack"><PageHeader title="مقایسهٔ گروه‌ها" back={{ href: root, label: "تحلیل آزمون" }} /><p role="alert">{error}</p></section>;
 return <section className="comparison stack"><PageHeader title="مقایسهٔ گروه‌ها" description={d.title} back={{ href: root + "?keyVersion=" + d.keyVersion, label: "تحلیل آزمون" }} />
 <div className="comparison-toolbar"><form action={root + "/groups"}><label htmlFor="comparison-key">نسخهٔ کلید کارنامه</label><div><select id="comparison-key" name="keyVersion" defaultValue={d.keyVersion}>{d.keyVersions.map(v => <option key={v} value={v}>{v === 0 ? "کلید اولیه" : "نسخهٔ " + number(v)}</option>)}</select><button type="submit">اعمال نسخهٔ کلید</button></div></form><p>ترتیب نمایش بر پایهٔ نام گروه است.</p></div>
 <section className="comparison-scope"><h2>گروه‌های ثبت‌شده هنگام شروع</h2><p>مبنای هر هنرجو، آخرین تلاش تحویل‌شدهٔ اوست. تغییر نام یا عضویت گروه، سابقهٔ ثبت‌شده برای همان تلاش را عوض نمی‌کند.</p>
 <dl><div><dt>هنرجوی تحویل‌دهنده</dt><dd>{number(d.submitted)}</dd></div><div><dt>با سابقهٔ گروه</dt><dd>{number(d.snapshotted)}</dd></div><div><dt>بدون سابقهٔ معتبر</dt><dd>{number(d.unknown)}</dd></div></dl>
 {d.unknown > 0 && <p className="comparison-scope-note">{number(d.unknown)} هنرجو خارج از دسته‌بندی گروه‌هاست؛ گروهِ تلاش‌های قدیمی از عضویت امروز حدس زده نمی‌شود.</p>}
 {d.overlapping > 0 && <p className="comparison-scope-note">{number(d.overlapping)} هنرجو عضو چند گروه بوده است و در هر گروه خود شمرده می‌شود؛ جمع ردیف‌ها لزوماً برابر تعداد هنرجویان نیست.</p>}
 </section>
 {d.items.length>0&&<ComparisonBars title="نمودار مقایسهٔ گروه‌های همین صفحه" description="میانگین نسبیِ کارنامه‌های معتبر؛ نمونهٔ ناکافی به صفر تبدیل نمی‌شود." points={d.items.map(g=>({id:g.id,label:g.ungrouped?"بدون گروه در زمان شروع":g.title+(g.variant>0?" · سابقهٔ هم‌نام "+number(g.variant):""),value:g.meanPercent,count:g.released,total:g.participants}))}/>}
 <div className="comparison-results-heading"><h2>کارنامه‌ها به تفکیک گروه</h2><p>{number(d.total)} ردیف تاریخی · حداقل {number(d.minimum)} کارنامهٔ معتبر برای میانگین و پراکندگی</p></div>
 {!d.items.length ? <div className="comparison-empty"><h3>{d.submitted ? "سابقهٔ گروه برای این تلاش‌ها موجود نیست" : "هنوز داده‌ای برای مقایسه وجود ندارد"}</h3><p>گروه در شروع تلاش‌های جدید ثبت می‌شود. پس از تحویل و انتشار کارنامه، مقایسه از همین‌جا در دسترس خواهد بود؛ سوابق قبلی بازسازی نمی‌شوند.</p><Link href={root}>بازگشت به تحلیل آزمون</Link></div> : <ul className="comparison-records" role="list">{d.items.map(group => <li key={group.id}><article className="comparison-record"><div className="comparison-group-name"><h3>{group.ungrouped ? "بدون گروه در زمان شروع" : group.title}</h3><p>{group.variant > 0 && <>سابقهٔ هم‌نام {number(group.variant)} · </>}{group.ungrouped ? "نبود عضویت ثبت‌شده است؛ سابقهٔ نامعلوم نیست." : "نام ثبت‌شده در زمان شروع تلاش"}</p></div>
 <dl><div><dt>تحویل‌دهنده</dt><dd>{number(group.participants)}</dd></div><div><dt>کارنامهٔ معتبر</dt><dd>{number(group.released)} <small>از {number(group.participants)}</small></dd></div><div className="comparison-mean"><dt>میانگین نسبی</dt><dd>{group.meanPercent === null ? <span className="comparison-insufficient">دادهٔ ناکافی</span> : <bdi dir="ltr">{number(group.meanPercent)}٪</bdi>}</dd></div><div><dt>انحراف معیار</dt><dd>{group.stdDevPercent === null ? <span className="comparison-insufficient">دادهٔ ناکافی</span> : <><bdi dir="ltr">{number(group.stdDevPercent)}</bdi><small> واحد درصد</small></>}</dd></div></dl>
 <p className="comparison-record-note">{number(group.pending)} مورد بدون کارنامهٔ کامل و سازگارِ همین نسخهٔ کلید.{group.released < d.minimum && <> برای نمایش میانگین و پراکندگی، حداقل {number(d.minimum)} کارنامهٔ معتبر لازم است.</>}</p>
 </article></li>)}</ul>}
 <PageLinks page={d.page} total={d.total} size={d.pageSize} label="صفحه‌بندی مقایسهٔ گروه‌ها" href={page => root + "/groups?" + new URLSearchParams({ page: String(page), keyVersion: String(d.keyVersion) })} />
 <details className="comparison-method"><summary>روش مقایسه و حدود خواندن نتیجه</summary><div><p>تلاش‌های دارای سابقهٔ معتبر، حتی بدون عضویت در گروه، قابل دسته‌بندی‌اند. عنوان‌های متفاوتِ ثبت‌شده در گذشته جدا نمایش داده می‌شوند. هیچ عضویت یا نام گروهی از وضعیت امروز جایگزین گذشته نمی‌شود.</p><p>فقط آخرین کارنامهٔ کامل و منتشرشده با نسخهٔ کلید انتخابی، مجموعه و نسخهٔ سؤال‌های یکسان، بارم‌های مطابق و مجموع سازگار وارد میانگین می‌شود. ثبت ارائهٔ تک‌تک سؤال‌ها شرط میانگین نمرهٔ کل این بخش نیست.</p><p>میانگین از نمرهٔ کل تقسیم بر بارم کل به دست می‌آید؛ انحراف معیار نمونه، پراکندگی همین نمرات نسبی را توصیف می‌کند. بارم‌ها و نمرات منفی تغییر داده نمی‌شوند. حداقل تعداد این بخش تضمین دقت آماری نیست.</p><p>این مقایسه توصیفی است؛ رتبه، آزمون معناداری یا حکم دربارهٔ اثر روش تدریس تولید نمی‌کند. اعضای مشترک و پوشش متفاوت کارنامه‌ها را هنگام خواندن تفاوت‌ها در نظر بگیرید.</p></div></details>
 </section>;
}
