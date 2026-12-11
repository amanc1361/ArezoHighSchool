import Link from "next/link";
import {cookies} from "next/headers";
import {Chart,ComparisonBars} from "../charts/Chart";
import {fa} from "../charts/format";
import {InsightFilters} from "./InsightFilters";
import {PageHeader} from "../workspace/PageHeader";
import type {components} from "../identity/schema";
import "./insights.css";
type Data=components["schemas"]["Insights"];
const date=(s:string)=>s?new Intl.DateTimeFormat("fa-IR",{year:"numeric",month:"short",day:"numeric",timeZone:"Asia/Tehran"}).format(new Date(s+"T12:00:00Z")):"";
export async function InsightsScreen({center,query,canExams}:{center:string;query:Record<string,string>;canExams:boolean}){
 const path=`/workspace/${encodeURIComponent(center)}/reports/insights`,source=query.source||(canExams?"exams":"learning"),q={...query,source},cookie=(await cookies()).get("arezo_session");
 const response=await fetch(new URL(`/api/centers/${encodeURIComponent(center)}/reports/insights?`+new URLSearchParams(q),process.env.API_ORIGIN),{cache:"no-store",headers:{Cookie:"arezo_session="+encodeURIComponent(cookie?.value??"")}});
 if(!response.ok){const p=await response.json().catch(()=>null);return <section className="insights"><PageHeader title="نمودارهای آموزشی"/><p role="alert">{p?.message||"دریافت نمودار انجام نشد."}</p><Link href={path}>بازگشت به نمای اصلی و پاک‌کردن فیلترها</Link></section>}
 const d=await response.json() as Data;
 const link=(patch:Record<string,string>)=>path+"?"+new URLSearchParams({...d.query,...patch});
 const title=(options:Data["years"],id:string)=>options.find(o=>o.id===id)?.title||"انتخاب فعلی";
 const trend=d.trend.map(p=>({...p,label:source==="learning"?"هفتهٔ "+date(p.date):p.label,href:source==="exams"?`/workspace/${center}/analysis/${p.id}`:d.query.student?`/workspace/${center}/reports/students/${encodeURIComponent(d.query.student)}?section=learning&startsOn=${d.query.startsOn}&endsOn=${d.query.endsOn}`:undefined}));
 const comparison=(points:Data["classes"],key:string)=>points.map(p=>({...p,href:p.id==="unclassified"?undefined:link({[key]:p.id,student:"",...(key==="trackId"?{classId:""}:{})})}));
 return <section className="insights"><PageHeader title="نمودارهای آموزشی" description="از نمای مدرسه تا نتیجهٔ هر هنرجو؛ بر پایهٔ نمره‌های منتشرشده"/>
 <nav className="insight-sources" aria-label="منبع نمودار">{canExams&&<Link aria-current={source==="exams"?"page":undefined} href={link({source:"exams"})}>تحلیل آزمون‌ها</Link>}<Link aria-current={source==="learning"?"page":undefined} href={link({source:"learning"})}>پیشرفت درسی و فعالیت‌ها</Link></nav>
 <InsightFilters key={JSON.stringify(d.query)} path={path} data={d}/>
 <nav className="insight-breadcrumb" aria-label="محدودهٔ تحلیل"><Link href={link({trackId:"",classId:"",student:""})}>{d.assignedOnly?"درس‌های مجاز شما":"کل مدرسه"}</Link>{d.query.trackId&&<Link href={link({classId:"",student:""})}>{title(d.trackOptions,d.query.trackId)}</Link>}{d.query.classId&&<Link href={link({student:""})}>{title(d.classOptions,d.query.classId)}</Link>}{d.query.student&&<span aria-current="page">{title(d.studentOptions,d.query.student)}</span>}</nav>
 <dl className="insight-summary">{[["هنرجو در محدوده",fa(d.students)],["نمرهٔ منتشرشدهٔ معتبر",fa(d.scored)],["بدون نمرهٔ قابل محاسبه",fa(d.pending)],["میانگین نسبی",d.mean===null?"دادهٔ ناکافی":fa(d.mean)+"٪"]].map(([label,v])=><div key={label}><dt>{label}</dt><dd>{v}</dd></div>)}</dl>
 <p className="insight-window">{d.query.yearId&&<>{title(d.years,d.query.yearId)} · </>}{date(d.query.startsOn)} تا {date(d.query.endsOn)} · {source==="exams"?"آخرین تحویل هر هنرجو در هر آزمون، با آخرین نسخهٔ کلید":"فعالیت‌های آغازشده و آخرین ارزیابی منتشرشده"}{d.assignedOnly&&" · فقط درس‌های تخصیص‌یافته به شما"}</p>
 {d.unclassified>0&&<p className="insight-notice">{fa(d.unclassified)} نتیجه، کلاس یا رشتهٔ قابل انتساب ندارد. این نتایج در آمار مدرسه و ردیف «دسته‌بندی‌نشده» حفظ می‌شوند؛ گروه داوطلبی جای کلاس آموزشی قرار نمی‌گیرد.</p>}
 <Chart title={source==="exams"?"روند نتایج آزمون‌ها":"روند هفتگی نمره‌های درسی"} description={source==="exams"?"هر نقطه یک آزمون است؛ محور افقی ترتیب زمانی آزمون‌ها و محور عمودی نمرهٔ نسبی است. برای جزئیات، نقطه را انتخاب کنید.":"هر نقطه یک هفته از شنبه است؛ میانگین نمره‌های منتشرشدهٔ فعالیت‌های همان هفته. هفته‌های بدون نمره به صفر تبدیل نمی‌شوند."} points={trend} switchable/>
 <div className="insight-chart-grid"><ComparisonBars title={d.query.student?"نتایج هنرجو به تفکیک کلاس":"مقایسهٔ کلاس‌ها"} description="میانگین نمره‌های نسبی؛ انتخاب نام کلاس، گزارش را به همان کلاس محدود می‌کند." points={comparison(d.classes,"classId")}/><ComparisonBars title={d.query.student?"نتایج هنرجو به تفکیک رشته":"مقایسهٔ رشته‌ها"} description="مقیاس مشترک؛ هر نتیجه یک بار در رشتهٔ منبع خود محاسبه می‌شود." points={comparison(d.tracks,"trackId")}/></div>
 <Chart title="توزیع نمره‌های منتشرشده" description="ارتفاع ستون، تعداد نمره‌های معتبر در هر بازه است؛ مقدار صفر یک نمرهٔ واقعی است و با نبود نمره تفاوت دارد." points={d.bands.map(p=>({...p,count:p.count}))} unit="" kind="bar"/>
 {d.query.student&&<Link className="insight-person-link" href={`/workspace/${center}/reports/students/${encodeURIComponent(d.query.student)}`}>بازکردن گزارش کامل این هنرجو</Link>}
 <details className="insight-method"><summary>مبنای محاسبه و حدود تفسیر نمودارها</summary><div><p>هر کارنامهٔ آزمون یا ارزیابی فعالیت یک مشاهده است؛ میانگین، میانگین درصد نمره از بارم همان نتیجه است، نه میانگین میانگین کلاس‌ها. شمار نمره‌ها با تعداد هنرجویان فرق دارد. در نمای جمعی حداقل ۱۰ نمرهٔ معتبر و در نمای شخصی یک نمره لازم است؛ این حداقل تضمین اعتبار آماری نیست.</p><p>{source==="exams"?"فقط کارنامهٔ کامل، منتشرشده و سازگار با نسخهٔ سؤال، بارم و آخرین نسخهٔ کلید وارد میانگین می‌شود. کلید تازه تا انتشار دوبارهٔ کارنامه به نمرهٔ قبلی وصل نمی‌شود. کلاس و رشته از ثبت‌نام تاریخ‌دار فعلی در روز تحویل خوانده می‌شوند؛ این انتساب، سابقهٔ تغییرناپذیر زمان آزمون نیست و موارد مبهم دسته‌بندی نمی‌شوند.":"کلاس و رشته از ارائهٔ آموزشی خود فعالیت خوانده می‌شوند. معافیت و فعالیت لغوشده وارد مخرج نمی‌شوند؛ نبود نتیجهٔ منتشرشده، صفر تلقی نمی‌شود. میانگین این بخش نمرهٔ رسمی سالانه یا پودمانی نیست."}</p><p>تغییر نمره بین آزمون‌ها یا فعالیت‌های متفاوت به‌تنهایی اثبات پیشرفت یا افت یادگیری نیست. محتوا، بارم، جمعیت و پوشش انتشار را هم بررسی کنید. مقادیر منفی یا بیش از ۱۰۰ پنهان نمی‌شوند. این نمودارها نمرهٔ منبع را تغییر نمی‌دهند.</p></div></details>
 </section>
}
