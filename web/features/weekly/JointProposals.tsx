"use client";
import {useEffect,useId,useRef,useState,type FormEvent} from "react";
import type {components} from "../identity/schema";
import {clock,weekdays,slotWindow,type Choice,type Entry,type Input,type Pattern} from "./types";
import styles from "./joint-proposals.module.css";

type Result=components["schemas"]["WeeklyReplans"];
type Weight="keepTimes"|"compactDays"|"spreadDays"|"teacherPreferences";
const weightFields:{key:Weight;label:string;hint:string}[]=[
 {key:"keepTimes",label:"حفظ زمان فعلی",hint:"جابه‌جایی کمترِ دقیقه‌های تدریس"},
 {key:"compactDays",label:"کاهش زنگ خالی",hint:"زنگ تدریسِ خالی بین جلسه‌های هر کلاس"},
 {key:"teacherPreferences",label:"ترجیح زمانی دبیران",hint:"دقیقه‌ـ‌دبیر خارج از بازه‌های ترجیحی ثبت‌شده"},
 {key:"spreadDays",label:"توازن بار روزها",hint:"اختلاف روز پُر و کم‌بارِ هر کلاس"},
];
const number=(n:number)=>n.toLocaleString("fa");
export function JointProposals({center,planId,value,pattern,choices,disabled,active,onApply,onPlan}:{center:string;planId:string;value:Input;pattern:Pattern|null;choices:Choice[];disabled:boolean;active:boolean;onApply:(entries:Entry[])=>string|void;onPlan:()=>void}){
 const uid=useId();
 const [ids,setIDs]=useState<string[]>([]),[weights,setWeights]=useState<Record<Weight,string>>({keepTimes:"1",compactDays:"1",spreadDays:"1",teacherPreferences:"1"});
 const selected=ids.filter(id=>value.entries.some(e=>e.id===id));
 const parsed={keepTimes:Number(weights.keepTimes),compactDays:Number(weights.compactDays),spreadDays:Number(weights.spreadDays),teacherPreferences:Number(weights.teacherPreferences)};
 const validWeights=Object.values(weights).every(n=>n.trim()!==""&&Number.isInteger(Number(n))&&Number(n)>=0&&Number(n)<=10)&&Object.values(parsed).some(n=>n>0);
 const fingerprint=JSON.stringify({planId,value,selected,weights}),current=useRef(fingerprint);current.current=fingerprint;
 const controller=useRef<AbortController|null>(null),generation=useRef(0);
 const [result,setResult]=useState<{key:string;data:Result}|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const fresh=result?.key===fingerprint?result.data:null;
 const title=(id:string)=>choices.find(x=>x.id===id)?.title||"انتخاب ثبت‌شده";
 const displayEntries=pattern?value.entries.toSorted((a,b)=>{
  const x=slotWindow(a,pattern),y=slotWindow(b,pattern);
  return (x.day+1)%7-(y.day+1)%7||x.start-y.start||title(a.classId).localeCompare(title(b.classId),"fa")||a.id.localeCompare(b.id);
 }):value.entries;
 const ready=!!pattern&&value.entries.length>0&&value.entries.length<=40&&selected.length>0&&selected.length<=6&&validWeights&&value.title.trim()!=="";
 useEffect(()=>{generation.current++;controller.current?.abort();setBusy(false);setError("");if(!active)setResult(null);return()=>{generation.current++;controller.current?.abort()}},[fingerprint,active]);
 async function search(event:FormEvent){
  event.preventDefault();if(!ready||disabled||!active)return;
  controller.current?.abort();const request=new AbortController();controller.current=request;
  const turn=++generation.current,key=fingerprint;setBusy(true);setResult(null);setError("");
  try{
   const response=await fetch(`/api/centers/${encodeURIComponent(center)}/weekly-plans/replan`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({id:planId,value,moveIds:selected,weights:parsed}),signal:AbortSignal.any([request.signal,AbortSignal.timeout(25000)])});
   if(!response.ok){const problem=await response.json().catch(()=>null);throw Error(problem?.message||"دریافت پیشنهادها انجام نشد؛ دوباره تلاش کنید.")}
   const data:Result=await response.json();if(turn===generation.current&&key===current.current)setResult({key,data});
  }catch(e){if(!request.signal.aborted&&turn===generation.current)setError(e instanceof DOMException&&e.name==="TimeoutError"?"مهلت جست‌وجو پایان یافت؛ تعداد جلسه‌های قابل‌جابه‌جایی را کمتر کنید یا دوباره تلاش کنید.":e instanceof Error?e.message:"دریافت پیشنهادها انجام نشد.")}
  finally{if(turn===generation.current)setBusy(false)}
 }
 function when(entry:Entry){
  if(!pattern)return null;const w=slotWindow(entry,pattern);
  return <>{weekdays.find(d=>d.id===w.day)?.title} · {pattern.shifts.find(s=>s.id===w.shift)?.title} · <bdi dir="ltr">{clock(w.start)}–{clock(w.end)}</bdi></>;
 }
 return <section className={styles.proposals} aria-labelledby={uid+"-title"}>
 <header><h2 id={uid+"-title"}>پیشنهادهای چندجلسه‌ای</h2><p>جلسه‌های قابل‌جابه‌جایی را خودتان مشخص کنید؛ کلاس، درس، دبیران، فضا و مدت هر جلسه حفظ می‌شوند. بقیهٔ جدول ثابت می‌ماند.</p></header>
 {!pattern||!value.entries.length?<div className={styles.empty}><h3>ابتدا جلسه‌های طرح را در جدول مشخص کنید</h3><p>این بخش زمان جلسه‌های موجود را با هم تنظیم می‌کند؛ از هدف ساعت، جلسهٔ تازه نمی‌سازد.</p><button type="button" className="secondary" onClick={onPlan}>رفتن به برنامه‌ریزی</button></div>:<form onSubmit={search} aria-label="تنظیم پیشنهادهای چندجلسه‌ای">
 <fieldset disabled={disabled} className={styles.selection}><legend>جلسه‌های قابل‌جابه‌جایی</legend><p id={uid+"-selection-help"}>{number(selected.length)} جلسه قابل‌جابه‌جایی · {number(value.entries.length-selected.length)} جلسه ثابت. حداکثر ۶ جلسه را انتخاب کنید.</p>
 <details open><summary>انتخاب جلسه‌ها و مشاهدهٔ زمان فعلی</summary><ul role="list">{displayEntries.map(entry=><li key={entry.id}><input id={uid+"-"+entry.id} type="checkbox" value={entry.id} checked={selected.includes(entry.id)} disabled={!selected.includes(entry.id)&&selected.length>=6} aria-describedby={uid+"-selection-help"} onChange={()=>setIDs(old=>old.includes(entry.id)?old.filter(id=>id!==entry.id):[...old,entry.id])}/><label htmlFor={uid+"-"+entry.id}><strong>{title(entry.classId)} · {title(entry.offeringId)}</strong><span>{when(entry)}</span><small>{selected.includes(entry.id)?"اجازهٔ جابه‌جایی دارد":"ثابت می‌ماند"}</small></label></li>)}</ul></details>
 </fieldset>
 <fieldset disabled={disabled} className={styles.preferences}><legend>وزن ترجیح‌ها</legend><p id={uid+"-weights-help"}>۰ یعنی بدون اثر؛ وزن بیشتر یعنی اهمیت بیشتر در مقایسه. دست‌کم یک وزن باید مثبت باشد.</p><div>{weightFields.map(field=><div key={field.key}><label htmlFor={uid+"-"+field.key}>{field.label}</label><p id={uid+"-"+field.key+"-help"}>{field.hint}</p><input id={uid+"-"+field.key} type="number" inputMode="numeric" min={0} max={10} step={1} required value={weights[field.key]} aria-describedby={uid+"-"+field.key+"-help "+uid+"-weights-help"} onChange={e=>setWeights(old=>({...old,[field.key]:e.target.value}))}/></div>)}</div></fieldset>
 {value.entries.length>40&&<p className={styles.limit}>این جست‌وجو برای طرح‌های تا ۴۰ جلسه است؛ ویرایش دستی همچنان در دسترس است.</p>}
 {!selected.length&&<p className={styles.hint}>برای ساخت پیشنهاد، حداقل یک جلسه را قابل‌جابه‌جایی کنید.</p>}
 {!validWeights&&<p className={styles.hint}>وزن‌ها باید عدد صحیح بین ۰ و ۱۰ باشند و دست‌کم یکی مثبت باشد.</p>}
 <button type="submit" disabled={disabled||!ready||busy}>{busy?"در حال ساخت پیشنهادها…":error?"تلاش مجدد برای پیشنهادها":"ساخت و مقایسهٔ پیشنهادها"}</button>
 {busy&&<div className={styles.loading}><progress aria-label="بررسی ترکیب‌های زمان‌بندی"/><p>محدودیت‌ها بررسی می‌شوند؛ تغییر انتخاب‌ها یا خروج از این بخش، جست‌وجوی فعلی را کنار می‌گذارد.</p></div>}
 </form>}
 {error&&<p role="alert" className={styles.error}>{error}</p>}
 {result&&!fresh&&<p className={styles.limit}>انتخاب‌ها، وزن‌ها یا پیش‌نویس تغییر کرده‌اند؛ پیشنهادهای قبلی قابل اعمال نیستند. دوباره پیشنهاد بگیرید.</p>}
 {fresh&&<section className={styles.results} aria-label="مقایسهٔ پیشنهادهای زمان‌بندی"><div className={styles.coverage}><h3>نتیجهٔ جست‌وجوی همین پیش‌نویس</h3><p role="status">{number(fresh.checked)} بررسی · {number(fresh.evaluated)} ترکیب کاملِ سازگار · {number(fresh.movable)} جلسه قابل‌جابه‌جایی و {number(fresh.pinned)} جلسه ثابت</p><p>حداکثر سه پیشنهاد با کمترین هزینه از میان ترکیب‌های بررسی‌شده نمایش داده می‌شوند؛ بهینه‌بودن کلی تضمین نمی‌شود.</p></div>
 <p className={styles.hint}>{fresh.preferenceInstructors ? `${number(fresh.preferenceInstructors)} دبیر دارای ترجیح ثبت‌شده؛ دقیقهٔ تدریس بیرون از ترجیح برای هر دبیر جدا محاسبه می‌شود. هزینه شامل جلسه‌های ثابت هم هست.` : "برای دبیران این طرح ترجیح زمانی ثبت نشده است؛ این معیار خنثی است."} زمان آزاد همچنان قید قطعی است.</p>
 {fresh.limited&&<p className={styles.limit}>جست‌وجو محدود بوده است؛ ترکیب‌ها یا زمان‌های بررسی‌نشده ممکن است مناسب‌تر باشند.</p>}
 {!fresh.items.length&&<div className={styles.empty}><h3>پیشنهاد کامل و سازگاری پیدا نشد</h3><p>موانع و جلسه‌های ثابت را بررسی کنید یا انتخاب‌ها را تغییر دهید. این نتیجه، اثبات ناممکن‌بودن برنامه نیست.</p></div>}
 <ol role="list" className={styles.records}>{fresh.items.map((proposal,index)=><li key={index}><article><header><h3>پیشنهاد {number(index+1)}</h3><p>هزینهٔ ترجیح‌ها: <strong>{number(proposal.cost)}</strong></p></header><dl><div><dt>جلسهٔ جابه‌جاشده</dt><dd>{number(proposal.metrics.moved)} <small>· {number(proposal.metrics.movedMinutes)} دقیقه تدریس</small></dd></div><div><dt>زنگ خالی بین جلسه‌ها</dt><dd>{number(proposal.metrics.gapMinutes)} <small>دقیقه</small></dd></div><div><dt>مجموع اختلاف بار روزها</dt><dd>{number(proposal.metrics.imbalanceMinutes)} <small>دقیقه</small></dd></div><div><dt>خارج از ترجیح دبیران</dt><dd>{number(proposal.metrics.preferenceMinutes)} <small>دقیقه‌ـ‌دبیر</small></dd></div></dl>
 <details><summary>زمان فعلی و پیشنهادی جلسه‌ها</summary><ul role="list">{proposal.entries.map(entry=><li key={entry.id}><strong>{title(entry.classId)} · {title(entry.offeringId)}</strong><p>فعلی: {when(value.entries.find(e=>e.id===entry.id)||entry)}</p><p>پیشنهادی: {when(entry)}</p></li>)}</ul></details>
 <button type="button" className="secondary" disabled={disabled||busy||proposal.metrics.moved===0} aria-label={"اعمال پیشنهاد "+number(index+1)+" در پیش‌نویس طرح"} onClick={()=>{if(result?.key!==current.current)return;const issue=onApply(proposal.entries);if(issue)setError(issue)}}>{proposal.metrics.moved===0?"همین زمان‌ها در پیش‌نویس است":"اعمال در پیش‌نویس طرح"}</button></article></li>)}</ol>
 {fresh.blockers.length>0&&<details className={styles.method}><summary>{fresh.checked===0?"موانع بخش ثابت طرح":"موانع ترکیب‌های کنارگذاشته‌شده"}</summary><ul>{fresh.blockers.map((issue,index)=><li key={index}>{issue.message}</li>)}</ul></details>}
 </section>}
 <details className={styles.method}><summary>روش مقایسه و حدود پیشنهادها</summary><div><p>هزینه برابر است با دقیقه‌های تدریسِ جابه‌جاشده × وزن حفظ زمان، به‌علاوهٔ دقیقه‌های زنگ خالی × وزن کاهش فاصله، به‌علاوهٔ اختلاف بار روزها × وزن توازن. به این مجموع، دقیقه‌ـ‌دبیر خارج از ترجیح × وزن ترجیح زمانی دبیران اضافه می‌شود. هزینهٔ کمتر فقط ترجیح همین تنظیمات است؛ نمرهٔ کیفیت آموزشی نیست.</p><p>زنگ خالی، زنگ تدریسِ استفاده‌نشده بین اولین و آخرین جلسهٔ هر کلاس در یک روز و شیفت است؛ استراحت و فاصلهٔ تعریف‌نشده هزینه نمی‌گیرند. اختلاف بار، فاصلهٔ پُرترین و کم‌بارترین روز هر کلاس بین روزهای تدریس ساعت‌بندی است و برای کلاس‌های طرح جمع می‌شود.</p><p>در این مرحله تا ۶ جلسه در طرح‌های تا ۴۰ جلسه، حداکثر ۸ زمان برای هر جلسه و ۶۴ بررسی ترکیب انجام می‌شود. همهٔ پیشنهادهای نمایش‌داده‌شده کامل‌اند و checker هفتگی را گذرانده‌اند. تعطیلات، استثناهای تاریخ‌دار، هنرجویان مشترک و رزرو نهایی همچنان در پیش‌نمایش تاریخ‌دار و انتشار بررسی می‌شوند.</p><p>اعمال پیشنهاد فقط پیش‌نویس مرورگر را تغییر می‌دهد؛ طرح را دوباره بررسی و ذخیره کنید. انتشار، اقدام مستقل است.</p></div></details>
 </section>;
}
