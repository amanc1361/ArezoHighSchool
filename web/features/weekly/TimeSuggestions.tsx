"use client";
import {useEffect,useRef,useState} from "react";
import type {components} from "../identity/schema";
import {clock,weekdays,type Entry,type Input,type Pattern} from "./types";
import styles from "./time-suggestions.module.css";
type Result=components["schemas"]["WeeklyTimeSuggestions"];
const number=(n:number)=>n.toLocaleString("fa");
export function TimeSuggestions({center,planId,value,entry,pattern,disabled,onApply}:{center:string;planId:string;value:Input;entry:Entry;pattern:Pattern;disabled:boolean;onApply:(entry:Entry)=>string|void}){
 const fingerprint=JSON.stringify({planId,value,entry}),current=useRef(fingerprint);current.current=fingerprint;
 const request=useRef<AbortController|null>(null),generation=useRef(0);
 const [result,setResult]=useState<{key:string;data:Result}|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const duration=pattern.slots.filter(s=>entry.slotIds.includes(s.id)).reduce((n,s)=>n+s.endMinute-s.startMinute,0);
 const ready=!!entry.offeringId&&!!entry.spaceId&&entry.instructorIds.length>0&&duration>0;
 const fresh=result?.key===fingerprint?result.data:null;
 useEffect(()=>{generation.current++;request.current?.abort();setBusy(false);setError("");return()=>{generation.current++;request.current?.abort()}},[fingerprint]);
 async function search(){
  request.current?.abort();const controller=new AbortController();request.current=controller;
  const turn=++generation.current,key=fingerprint;setBusy(true);setError("");setResult(null);
  try{
   const response=await fetch(`/api/centers/${encodeURIComponent(center)}/weekly-plans/suggest-times`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({id:planId,value,entry}),signal:AbortSignal.any([controller.signal,AbortSignal.timeout(20000)])});
   if(!response.ok){const p=await response.json().catch(()=>null);throw Error(p?.message||"دریافت پیشنهاد انجام نشد؛ دوباره تلاش کنید.")}
   const data:Result=await response.json();if(turn===generation.current&&current.current===key)setResult({key,data});
  }catch(e){if(!controller.signal.aborted&&turn===generation.current)setError(e instanceof DOMException&&e.name==="TimeoutError"?"زمان جست‌وجو پایان یافت؛ دوباره تلاش کنید یا جلسه را دستی تنظیم کنید.":e instanceof Error?e.message:"دریافت پیشنهاد انجام نشد.")}
  finally{if(turn===generation.current)setBusy(false)}
 }
 return <section className={styles.suggestions} aria-labelledby="weekly-time-suggestions-title">
 <h3 id="weekly-time-suggestions-title">پیشنهاد زمان برای همین جلسه</h3>
 <p>با همین کلاس، درس، فضا و دبیران، زمان‌های مناسب برای {number(duration)} دقیقه تدریس پیدا می‌شوند. جلسه‌های دیگر جابه‌جا نمی‌شوند.</p>
 {!ready&&<p className={styles.hint}>ابتدا درس، فضای برگزاری، دبیران و زنگ‌های جلسه را انتخاب کنید.</p>}
 <button type="button" className="secondary" disabled={disabled||!ready||busy} onClick={search}>{busy?"در حال یافتن زمان…":error?"تلاش مجدد برای پیشنهاد زمان":"یافتن زمان‌های مناسب"}</button>
 {busy&&<div className={styles.loading}><progress aria-label="جست‌وجوی زمان‌های سازگار"/><p>قیدهای هفتگی بررسی می‌شوند؛ می‌توانید تنظیمات را تغییر دهید یا فرم را ببندید.</p></div>}
 {error&&<p role="alert">{error}</p>}
 {result&&!fresh&&<p className={styles.hint}>تنظیمات تغییر کرده‌اند؛ برای این جلسه دوباره پیشنهاد بگیرید.</p>}
 {fresh&&<div>
 <p role="status">{number(fresh.checked)} بازه از {number(fresh.total)} بازهٔ هم‌مدت بررسی شد؛ {number(fresh.items.length)} پیشنهاد سازگار.</p>
 {fresh.limited&&<p className={styles.limit}>جست‌وجو محدود بوده است؛ زمان‌های بررسی‌نشده ممکن است مناسب باشند. ترتیب پیشنهادها بر پایهٔ روز و ساعت است، نه بهترین‌بودن.</p>}
 {!fresh.items.length&&<p className={styles.empty}>در این جست‌وجو زمان مناسبی پیدا نشد. موانع را بررسی کنید، منابع یا مدت جلسه را تغییر دهید یا ویرایش دستی را ادامه دهید؛ ناممکن‌بودن برنامه اثبات نشده است.</p>}
 <ul role="list" className={styles.results}>{fresh.items.map((item,i)=><li key={item.slotIds.join(":")}><div><strong>{weekdays.find(d=>d.id===item.weekday)?.title} · {pattern.shifts.find(s=>s.id===item.shiftId)?.title}</strong><p><bdi dir="ltr">{clock(item.startMinute)}–{clock(item.endMinute)}</bdi> · {number(item.minutes)} دقیقه تدریس</p></div><button type="button" className="secondary" disabled={disabled||busy} aria-label={"اعمال پیشنهاد "+number(i+1)+" در پیش‌نویس"} onClick={()=>{if(current.current!==result?.key)return;const issue=onApply({...entry,slotIds:item.slotIds});if(issue)setError(issue)}}>اعمال در پیش‌نویس</button></li>)}</ul>
 {fresh.blockers.length>0&&<details className={styles.reasons}><summary>موانع مشاهده‌شده در جست‌وجو</summary><ul>{fresh.blockers.map((issue,i)=><li key={i}>{issue.message}</li>)}</ul></details>}
 </div>}
 <p className={styles.hint}>پیشنهاد، رزرو یا انتشار نیست. پس از اعمال، طرح را بررسی و ذخیره کنید؛ تعطیلات، استثناهای تاریخ‌دار و تداخل هنرجویان در پیش‌نمایش تاریخ‌دار و انتشار کنترل می‌شوند.</p>
 </section>;
}
