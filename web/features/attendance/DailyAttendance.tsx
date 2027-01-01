"use client";
import { SkeletonRows } from "../workspace/Skeleton";
import Link from "next/link";
import type { components } from "../identity/schema";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { PersianDateField } from "../../components/forms/PersianDateField";
import { Pagination } from "../../components/navigation/Pagination";
import { RecordList } from "../workspace/RecordList";
import { RecordRow, RecordStatus } from "../workspace/RecordRow";
import { MobileHelp } from "../workspace/MobileHelp";
import { addDays } from "../../lib/persian-date";
import { read, date, clock, statusTitle } from "./types";
import styles from "./daily.module.css";
type Report=components["schemas"]["AttendanceDailyReport"];
const labels:Record<string,string>={present:"حضور ثبت‌شده",absent:"غیبت در یک یا چند جلسه",late:"تأخیر ثبت‌شده",excused:"غیبت موجه",pending:"دفتر نهایی نشده / ثبت ناقص",upcoming:"جلسات هنوز آغاز نشده",no_sessions:"جلسهٔ قابل ثبت ندارد",draft_absent:"غیبت ثبت‌شدهٔ غیرقطعی",draft_late:"تأخیر ثبت‌شدهٔ غیرقطعی",cancelled:"لغوشده",not_held:"برگزار نشده"};
/* Short one-line labels for the stat cards only; the status select and the
   student rows keep the full names above. */
const shortLabels:Record<string,string>={present:"حضور ثبت‌شده",absent:"غیبت در جلسه‌ها",late:"تأخیر ثبت‌شده",excused:"غیبت موجه",pending:"دفتر نهایی‌نشده",upcoming:"جلسهٔ آغازنشده",no_sessions:"بدون جلسهٔ قابل ثبت",draft_absent:"غیبت غیرقطعی",draft_late:"تأخیر غیرقطعی"};
type Query={date:string;class:string;status:string;q:string};
function fromURL(raw:string){
 const p=new URLSearchParams(raw),page=Number(p.get("page")||1);
 return {query:{date:p.get("date")||"",class:p.get("class")||"",status:p.get("status")||"",q:p.get("q")||""},page:Number.isInteger(page)&&page>0?page:1};
}
function address(query:Query,page:number){
 const url=new URL(window.location.href);
 for(const [key,value] of Object.entries(query)){if(value)url.searchParams.set(key,value);else url.searchParams.delete(key)}
 if(page>1)url.searchParams.set("page",String(page));else url.searchParams.delete("page");
 return url;
}
export function DailyAttendance({center,canOpen}:{center:string;canOpen:boolean}){
 const queryKey=useSearchParams().toString();
 const [selection,setSelection]=useState<Query>(()=>fromURL(queryKey).query);
 const [data,setData]=useState<Report|null>(null),[classes,setClasses]=useState<Report["classes"]>([]),[busy,setBusy]=useState(true),[error,fail]=useState("");
 const [refresh,reload]=useState(0);
 const [sheet,setSheet]=useState(false);
 const applied=useRef(selection),generation=useRef(0);
 const root=`/api/centers/${encodeURIComponent(center)}/attendance/daily`;
 function navigate(query:Query,page=1){
  const url=address({...query,q:query.q.trim()},page);
  if(url.href===window.location.href)reload((n)=>n+1);else window.history.pushState(null,"",url);
 }
 useEffect(()=>{
  const {query,page}=fromURL(queryKey),version=++generation.current,abort=new AbortController();
  setBusy(true);setData(null);setSelection(query);fail("");
  read<Report>(root+"?"+new URLSearchParams({...query,page:String(page)}),abort.signal).then((result)=>{
   if(abort.signal.aborted||version!==generation.current)return;
   const resolved={...query,date:result.date};
   setData(result);setClasses(result.classes);applied.current=resolved;setSelection(resolved);
   const canonical=address(resolved,result.rows.page);
   if(canonical.href!==window.location.href)window.history.replaceState(null,"",canonical);
  }).catch((e)=>{if(!abort.signal.aborted&&version===generation.current)fail(e instanceof Error?e.message:"گزارش دریافت نشد.")})
   .finally(()=>{if(!abort.signal.aborted&&version===generation.current)setBusy(false)});
  return()=>abort.abort();
 },[root,queryKey,refresh]);
 useEffect(()=>{
  if(!sheet)return;
  const prev=document.body.style.overflow;
  document.body.style.overflow="hidden";
  return()=>{document.body.style.overflow=prev};
 },[sheet]);
 return <div className={styles.daily}>
  <div className="m2-filterbar">
   <input type="search" value={selection.q} maxLength={100} aria-label="جست‌وجوی نام یا نام کاربری" placeholder="جست‌وجوی نام یا نام کاربری"
    onChange={(e)=>setSelection({...selection,q:e.target.value})}
    onKeyDown={(e)=>{if(e.key==="Enter")navigate(selection)}} />
   <button type="button" className="m2-filter-open" data-active={Boolean(selection.class||selection.status)} aria-label="فیلتر گزارش روزانه" aria-haspopup="dialog" aria-expanded={sheet} onClick={()=>setSheet(true)}>فیلتر</button>
  </div>
  {sheet&&<button type="button" className="m2-sheet-backdrop" aria-label="بستن فیلتر" onClick={()=>setSheet(false)} />}
  <form className="m2-filter-form" data-open={sheet} data-sheet-title="فیلتر گزارش روزانه" aria-label="فیلتر گزارش روزانه"
   onKeyDown={(e)=>{if(e.key==="Escape")setSheet(false)}}
   onSubmit={(e)=>{e.preventDefault();setSheet(false);navigate(selection)}}>
   <button type="button" className="m2-sheet-close" aria-label="بستن فیلتر" onClick={()=>setSheet(false)}>×</button>
   <fieldset className={styles.filters} disabled={busy}>
   <div className={styles.dateGroup}>
    <PersianDateField label="روز گزارش" value={selection.date} onChange={(v)=>setSelection({...selection,date:v})} />
    {/* Desktop day navigation, attached to the date field as one segmented
        group; on mobile the quick chips below the filter bar do this job. */}
    <div className={styles.dayNav} role="group" aria-label="جابه‌جایی روز گزارش">
     <button type="button" disabled={!data||busy} onClick={()=>data&&navigate({...selection,date:addDays(data.date,-1)})}>روز قبل</button>
     <button type="button" disabled={!data||busy} onClick={()=>data&&navigate({...selection,date:data.today})}>امروز</button>
     <button type="button" disabled={!data||busy} onClick={()=>data&&navigate({...selection,date:addDays(data.date,1)})}>روز بعد</button>
    </div>
   </div>
   <label className={styles.field}>کلاس<select value={selection.class} onChange={(e)=>setSelection({...selection,class:e.target.value})}><option value="">همهٔ کلاس‌ها</option>{classes.map((c)=><option key={c.id} value={c.id}>{c.title}</option>)}</select></label>
   <label className={`${styles.field} m2-sheet-hide`}>نام یا نام کاربری<input value={selection.q} maxLength={100} onChange={(e)=>setSelection({...selection,q:e.target.value})} /></label>
   <label className={`${styles.field} m2-sheet-wide`}>وضعیت<select value={selection.status} onChange={(e)=>setSelection({...selection,status:e.target.value})}><option value="">همهٔ وضعیت‌ها</option>{Object.entries(labels).filter(([v])=>!["cancelled","not_held"].includes(v)).map(([v,t])=><option key={v} value={v}>{t}</option>)}</select></label>
   <button className={styles.primary} disabled={busy}>نمایش گزارش روزانه</button><button type="button" className={styles.clear} disabled={busy} onClick={()=>{setSheet(false);navigate({date:selection.date,class:"",status:"",q:""})}}>پاک‌کردن فیلترها</button>
  </fieldset></form>
  <div className={styles.quick}><button type="button" disabled={!data||busy} onClick={()=>data&&navigate({...selection,date:addDays(data.date,-1)})}>روز قبل</button><button type="button" disabled={!data||busy} onClick={()=>data&&navigate({...selection,date:data.today})}>امروز</button><button type="button" disabled={!data||busy} onClick={()=>data&&navigate({...selection,date:addDays(data.date,1)})}>روز بعد</button></div>
  {busy&&<SkeletonRows count={6} label="در حال دریافت وضعیت روزانهٔ مدرسه" />}
  {error&&<div className={styles.error} role="alert"><p>{error}</p><button type="button" disabled={busy} onClick={()=>reload((n)=>n+1)}>دریافت دوباره</button><button type="button" disabled={busy} onClick={()=>navigate({date:"",class:"",status:"",q:""})}>گزارش امروز و پاک‌کردن فیلترها</button></div>}
  {data&&<div className={styles.report} aria-busy={busy}>
   <div className={styles.head}>
    <h2>{date(data.date)}</h2>
    <span className={styles.count}>{data.summary.total?.toLocaleString("fa")||"۰"} دانش‌آموز در محدودهٔ روز و کلاس</span>
    {/* Desktop refresh beside the stats title; on mobile it stays in the
        quick chips row under the filter bar. */}
    <button type="button" className={styles.refresh} disabled={busy} onClick={()=>navigate(applied.current,data.rows.page)}>بازخوانی وضعیت ثبت‌شده</button>
   </div>
   <div className={styles.help}>
    <MobileHelp short="فقط دفترهای نهایی مبنای حضور/غیبت قطعی‌اند؛ غیبت در یک جلسه به معنی غیبت تمام روز نیست.">
     <p className={styles.note}>آمار بر اساس دانش‌آموز یکتا است. وجود غیبت در یک جلسه به معنی غیبت تمام روز نیست. فقط دفترهای نهایی مبنای حضور/غیبت قطعی‌اند؛ جلسهٔ آینده و دفتر نهایی‌نشده جدا هستند. آمار غیرقطعی ممکن است با وضعیت‌های دیگر هم‌پوشانی داشته باشد. جست‌وجو و وضعیت، فهرست را محدود می‌کنند.</p>
    </MobileHelp>
   </div>
   <div className={styles.summary}>{Object.entries(labels).filter(([v])=>!["cancelled","not_held"].includes(v)).map(([v,t])=><button type="button" key={v} disabled={busy} aria-pressed={applied.current.status===v} aria-label={`${t}: ${(data.summary[v]||0).toLocaleString("fa")} دانش‌آموز`} title={t} onClick={()=>navigate({...applied.current,status:applied.current.status===v?"":v})}><span>{shortLabels[v]||t}</span><strong>{(data.summary[v]||0).toLocaleString("fa")}</strong></button>)}</div>
   <RecordList title="وضعیت دانش‌آموزان" total={data.rows.total} page={data.rows.page} pageSize={data.rows.pageSize} layout="readonly" columns={["دانش‌آموز و کلاس","جلسات ثبت‌شده","جمع‌بندی روز","عملیات"]}
    items={data.rows.items.map((s)=>({id:String(s.accountId),searchText:s.name,content:<RecordRow title={s.name} description={<>{s.classes} · <bdi>{s.username}</bdi></>}
     details={[{label:"حاضر",value:s.present.toLocaleString("fa")},{label:"غایب",value:s.absent.toLocaleString("fa")},{label:"تأخیر",value:s.late.toLocaleString("fa")},{label:"نهایی نشده",value:s.pending.toLocaleString("fa")},{label:"غیبت غیرقطعی",value:s.draftAbsent.toLocaleString("fa")},{label:"تأخیر غیرقطعی",value:s.draftLate.toLocaleString("fa")}]}
     status={<RecordStatus tone={s.status==="absent"||s.status==="pending"?"attention":"neutral"}>{labels[s.status]}</RecordStatus>}
     extra={s.entries.length>0?<details className={styles.sessions}><summary>جزئیات {s.entries.length.toLocaleString("fa")} جلسهٔ این روز</summary><ul>{s.entries.map((entry)=><li key={entry.id}><div><strong>{entry.title}</strong><small>{entry.classTitle}</small><p><bdi>{clock(entry.startMinute)} – {clock(entry.endMinute)}</bdi> · {labels[entry.status]||statusTitle(entry.status)}</p>{entry.status==="pending"&&<small>وضعیت ثبت‌شدهٔ غیرقطعی: {statusTitle(entry.recordedStatus)}</small>}</div>{canOpen&&<Link href={`/workspace/${encodeURIComponent(center)}/attendance/${entry.id}?${new URLSearchParams({from:"daily",...applied.current,page:String(data.rows.page)})}`}>دفتر این جلسه</Link>}</li>)}</ul></details>:undefined}
    />}))}
    emptyTitle="دانش‌آموزی در این محدوده پیدا نشد" emptyDescription="تاریخ، کلاس و جست‌وجو را بررسی کنید. نبود سابقه به معنی غیبت نیست."
    footer={<Pagination page={data.rows.page} total={data.rows.total} size={data.rows.pageSize} disabled={busy} onChange={(p)=>navigate(applied.current,p)} label="صفحه‌بندی حضور روزانهٔ مدرسه" />}
   />
   <small className={styles.checkedAt}>زمان دریافت: {new Date(data.checkedAt).toLocaleString("fa-IR",{timeZone:data.timezone})} · منطقهٔ زمانی: <bdi>{data.timezone}</bdi></small>
  </div>}
 </div>;
}
