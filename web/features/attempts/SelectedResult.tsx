"use client";
import Link from "next/link";
import {useTransition} from "react";
import {useRouter} from "next/navigation";
import type {components} from "../identity/schema";
type Selection=components["schemas"]["AttemptSelectionResult"];
const number=(n:number)=>n.toLocaleString("fa",{maximumFractionDigits:2});
export function SelectedResult({value,center}:{value:Selection|null;center:string}){
 const router=useRouter(),[busy,start]=useTransition(),root=`/workspace/${encodeURIComponent(center)}/attempts/`;
 const chosen=value?.selected,policy=value?.policy==="best"?"بهترین نمرهٔ منتشرشده":"آخرین تلاش تحویل‌شده";
 return <section className="candidate-selection"><header><h2>نتیجهٔ منتخب آزمون</h2><button type="button" className="selection-refresh" disabled={busy} onClick={()=>start(()=>router.refresh())}>{busy?"در حال بازخوانی…":"بازخوانی نتیجه"}</button></header>
 {!value?<p role="alert">دریافت نتیجه انجام نشد. نتیجه را بازخوانی کنید؛ کارنامه‌های هر تلاش از رسید آن قابل مشاهده‌اند.</p>:<>
 <p className="selection-policy">مبنا: <strong>{policy}</strong> · {value.keyVersion===0?"کلید اولیه":"نسخهٔ کلید "+number(value.keyVersion)}</p>
 {value.status==="no_submissions"?<p>پس از تحویل تلاش و انتشار کارنامه، نتیجهٔ منتخب اینجا نمایش داده می‌شود.</p>:<>
 <dl className="selection-coverage">{[["تلاش تحویل‌شده",value.submitted],["کارنامهٔ معتبر هم‌کلید",value.published],["در انتظار کارنامهٔ هم‌کلید",value.pending]].map(([label,count])=><div key={label}><dt>{label}</dt><dd>{number(Number(count))}</dd></div>)}</dl>
 {chosen&&chosen.score100!==null?<div className="selection-chosen"><div><p>منتخب فعلی · تلاش {number(chosen.number)}</p><strong className="selection-score"><bdi>{number(chosen.score100/100)}</bdi><small> از {number(chosen.points100/100)}</small></strong>{value.provisional&&<p className="selection-provisional">موقت: {number(value.pending)} تلاش هنوز کارنامهٔ کامل و معتبرِ منتشرشده با این نسخهٔ کلید ندارد؛ بهترین نمره می‌تواند تغییر کند.</p>}</div><Link href={root+chosen.id+"/result?version="+chosen.reportVersion}>مشاهدهٔ کارنامهٔ منتخب</Link></div>:<p className="selection-pending">{value.policy==="latest"?"برای آخرین تلاش تحویل‌شده هنوز کارنامهٔ کامل و معتبرِ منتشرشده با کلید فعلی وجود ندارد؛ نمرهٔ تلاش قبلی جای آن نمایش داده نمی‌شود.":"هنوز کارنامهٔ کامل و منتشرشده‌ای با کلید فعلی برای انتخاب وجود ندارد."}</p>}
 <ol role="list" className="selection-attempts" aria-label="نتیجهٔ تلاش‌های تحویل‌شده">{value.attempts.map((a,i)=><li key={a.id}><div><h3>تلاش {number(a.number)}</h3><p>{chosen?.id===a.id?"منتخب فعلی":value.policy==="latest"&&i===0?"تلاش مبنا":"سابقهٔ تلاش"}</p></div><div><strong>{a.available&&a.score100!==null?number(a.score100/100)+" از "+number(a.points100/100):"در انتظار کارنامهٔ هم‌کلید"}</strong><p>{a.available?"کارنامهٔ منتشرشدهٔ نسخهٔ "+number(a.reportVersion):"نمرهٔ خصوصی نمایش داده نمی‌شود"}</p></div><Link href={root+a.id+"/result"}>کارنامه و نسخه‌های پیشین</Link></li>)}</ol>
 </>}
 <details className="selection-method"><summary>روش انتخاب و حفظ سوابق تلاش‌ها</summary><p>فقط تلاش‌های تحویل‌شده وارد انتخاب می‌شوند؛ تلاش در جریان نتیجهٔ قبلی را پنهان نمی‌کند. نمرهٔ صفر یا منفی حذف نمی‌شود. در نمرهٔ نسبی مساوی، تحویل جدیدتر و سپس شمارهٔ تلاش و شناسه ترتیب را تعیین می‌کنند. کارنامه‌های کلیدهای قبلی در صفحهٔ هر تلاش حفظ می‌شوند، اما با کلید فعلی مخلوط نمی‌شوند. نتیجهٔ این بخش با تحویل یا انتشار تازه ممکن است تغییر کند. تحلیل سؤال‌ها و نمودارهای مدیریتی همچنان جمعیتِ آخرین تحویل را دارند.</p></details>
 </>}
 </section>
}
