"use client";
import {useEffect,useId,useRef,useState,type FormEvent} from "react";
import type {components} from "../identity/schema";
import {clock,weekdays,slotWindow,type Choice,type Entry,type Input,type Pattern} from "./types";
import styles from "./joint-proposals.module.css";
import goalStyles from "./goal-proposals.module.css";
type Result=components["schemas"]["WeeklyGoalSuggestions"];
const number=(n:number)=>n.toLocaleString("fa");
export function GoalProposals({center,planId,value,pattern,choices,disabled,active,onApply,onPlan,onSettings}:{center:string;planId:string;value:Input;pattern:Pattern|null;choices:Choice[];disabled:boolean;active:boolean;onApply:(entries:Entry[])=>string|void;onPlan:(classId?:string)=>void;onSettings:(classId?:string)=>void}){
 const uid=useId(),[templates,setTemplates]=useState<Record<string,string>>({}),[weights,setWeights]=useState({compactDays:"1",spreadDays:"1",teacherPreferences:"1"}),[query,setQuery]=useState("");
 const title=(id:string)=>choices.find(x=>x.id===id)?.title||"ارائهٔ انتخاب‌شده";
 const rows=value.goals.map(goal=>{
  const entries=value.entries.filter(e=>e.offeringId===goal.offeringId);
  const assigned=pattern?entries.reduce((sum,e)=>sum+slotWindow(e,pattern).minutes,0):0;
  return {...goal,entries,assigned,remaining:Math.max(0,goal.minutes-assigned),title:title(goal.offeringId),classId:choices.find(c=>c.id===goal.offeringId)?.classId};
 }).toSorted((a,b)=>a.title.localeCompare(b.title,"fa")||a.offeringId.localeCompare(b.offeringId));
 const selected=rows.filter(row=>row.remaining>0&&row.entries.some(e=>e.id===templates[row.offeringId])).map(row=>templates[row.offeringId]);
 const normalize=(s:string)=>s.replaceAll("ي","ی").replaceAll("ك","ک").trim();
 const filtered=rows.filter(row=>normalize(row.title).includes(normalize(query)));
 const parsed={compactDays:Number(weights.compactDays),spreadDays:Number(weights.spreadDays),teacherPreferences:Number(weights.teacherPreferences)};
 const validWeights=Object.values(weights).every(v=>v.trim()!==""&&Number.isInteger(Number(v))&&Number(v)>=0&&Number(v)<=10)&&Object.values(parsed).some(n=>n>0);
 const fingerprint=JSON.stringify({planId,value,selected,weights}),current=useRef(fingerprint);current.current=fingerprint;
 const controller=useRef<AbortController|null>(null),generation=useRef(0);
 const [result,setResult]=useState<{key:string;data:Result}|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const fresh=result?.key===fingerprint?result.data:null;
 const ready=!!pattern&&value.title.trim()!==""&&value.entries.length<40&&selected.length>0&&selected.length<=3&&validWeights;
 useEffect(()=>{generation.current++;controller.current?.abort();setBusy(false);setError("");if(!active)setResult(null);return()=>{generation.current++;controller.current?.abort()}},[fingerprint,active]);
 async function search(event:FormEvent){
  event.preventDefault();if(!ready||disabled||!active)return;
  controller.current?.abort();const request=new AbortController();controller.current=request;const turn=++generation.current,key=fingerprint;
  setBusy(true);setError("");setResult(null);
  try{
   const response=await fetch(`/api/centers/${encodeURIComponent(center)}/weekly-plans/fill-goals`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({id:planId,value,patternRevision:pattern?.revision,templateIds:selected,weights:parsed}),signal:AbortSignal.any([request.signal,AbortSignal.timeout(25000)])});
   if(!response.ok){const problem=await response.json().catch(()=>null);throw Error(problem?.message||"دریافت پیشنهاد تکمیل هدف انجام نشد؛ دوباره تلاش کنید.")}
   const data:Result=await response.json();if(turn===generation.current&&current.current===key)setResult({key,data});
  }catch(e){if(!request.signal.aborted&&turn===generation.current)setError(e instanceof DOMException&&e.name==="TimeoutError"?"مهلت جست‌وجو پایان یافت؛ تعداد درس‌های انتخابی را کمتر کنید یا دوباره تلاش کنید.":e instanceof Error?e.message:"دریافت پیشنهاد انجام نشد.")}
  finally{if(turn===generation.current)setBusy(false)}
 }
 function when(entry:Entry){if(!pattern)return null;const w=slotWindow(entry,pattern);return <>{weekdays.find(d=>d.id===w.day)?.title} · <bdi dir="ltr">{clock(w.start)}–{clock(w.end)}</bdi> · {number(w.minutes)} دقیقه تدریس</>}
 const covered=rows.length>0&&rows.every(row=>row.remaining===0);
 return <section className={styles.proposals} aria-labelledby={uid+"-title"}>
 <header><h2 id={uid+"-title"}>تکمیل هدف هفتگی</h2><p>جلسه‌های تازه برای ساعت باقی‌مانده پیشنهاد می‌شوند؛ همهٔ جلسه‌های فعلی ثابت‌اند. برای هر درس، یک جلسهٔ مبنا انتخاب کنید تا نوع درس، دبیران و فضا بدون حدس حفظ شوند.</p></header>
 {!pattern||!rows.length?<div className={styles.empty}><h3>ابتدا هدف ساعت هفتگی درس‌ها را مشخص کنید</h3><p>هدف هفتگی با ساعت مصوب کل دوره متفاوت است؛ هدف را در «تنظیمات و ساعت‌ها» به دقیقه وارد کنید.</p><button type="button" className="secondary" onClick={()=>onSettings()}>رفتن به هدف‌های هفتگی</button></div>:<>
 {covered&&<div className={styles.coverage}><h3>هدف‌های هفتگیِ ثبت‌شده پوشش دارند</h3><p>جلسهٔ تازه‌ای لازم نیست. ساعت‌های بیش از هدف خودکار حذف نمی‌شوند؛ در صورت نیاز هدف یا جدول را اصلاح کنید.</p></div>}
 <form onSubmit={search} aria-label="تنظیم پیشنهاد تکمیل هدف هفتگی">
 <div><label htmlFor={uid+"-filter"}>جست‌وجوی درسِ هدف‌گذاری‌شده</label><input id={uid+"-filter"} type="search" value={query} onChange={e=>setQuery(e.target.value)}/></div>
 <fieldset disabled={disabled} className={goalStyles.targets}><legend>درس و جلسهٔ مبنا</legend><p>{number(selected.length)} درس انتخاب شده؛ حداکثر ۳ درس با کسری ساعت را انتخاب کنید. منابع جلسهٔ مبنا برای جلسه‌های تازه حفظ می‌شوند.</p>
 {!filtered.length&&<p>درسی با این جست‌وجو پیدا نشد. عبارت را تغییر دهید یا جست‌وجو را پاک کنید.</p>}
 {filtered.map(row=>{
  const chosen=row.entries.find(entry=>entry.id===templates[row.offeringId]);
  return <section key={row.offeringId} className={goalStyles.target} aria-label={row.title}><div className={goalStyles.choice}><input id={uid+"-pick-"+row.offeringId} type="checkbox" value={row.offeringId} checked={!!chosen&&row.remaining>0} disabled={!row.remaining||!row.entries.length||(!chosen&&selected.length>=3)} onChange={e=>setTemplates(old=>({...old,[row.offeringId]:e.target.checked?row.entries[0].id:""}))}/><label htmlFor={uid+"-pick-"+row.offeringId}>{row.title}</label></div>
  <dl><div><dt>هدف هفتگی</dt><dd>{number(row.minutes)} <small>دقیقه</small></dd></div><div><dt>تخصیص فعلی</dt><dd>{number(row.assigned)} <small>دقیقه</small></dd></div><div><dt>کسری ساعت</dt><dd>{number(row.remaining)} <small>دقیقه</small></dd></div></dl>
  {row.assigned>row.minutes&&<p className={styles.hint}>{number(row.assigned-row.minutes)} دقیقه بیش از هدف؛ جلسهٔ فعلی برداشته نمی‌شود.</p>}
  {!row.entries.length?<div><p>این درس جلسهٔ مبنا ندارد. ابتدا یک جلسه با نوع درس، دبیران و فضای مشخص در جدول قرار دهید.</p><button type="button" className="secondary" onClick={()=>onPlan(row.classId)}>ساخت جلسهٔ مبنا در جدول</button></div>:chosen&&row.remaining>0?<div className={goalStyles.template}><label htmlFor={uid+"-source-"+row.offeringId}>جلسهٔ مبنای {row.title}</label><select id={uid+"-source-"+row.offeringId} value={chosen.id} onChange={e=>setTemplates(old=>({...old,[row.offeringId]:e.target.value}))}>{row.entries.map(entry=><option key={entry.id} value={entry.id}>{entry.lessonKind==="practical"?"عملی":"نظری"} · {pattern&&weekdays.find(d=>d.id===slotWindow(entry,pattern).day)?.title} · {pattern&&clock(slotWindow(entry,pattern).start)}</option>)}</select><p>نوع: {chosen.lessonKind==="practical"?"عملی":"نظری"} · فضا: {title(chosen.spaceId)} · دبیران: {chosen.instructorIds.map(title).join("، ")}</p><p className={styles.hint}>مدت جلسه‌های تازه فقط از مدت‌های مجاز همین ارائه انتخاب می‌شود؛ یادداشتِ جلسهٔ مبنا کپی نمی‌شود.</p></div>:row.remaining===0?<p className={styles.hint}>این هدف کسری ندارد.</p>:null}
  </section>;
 })}
 </fieldset>
 <fieldset disabled={disabled} className={goalStyles.weights}><legend>وزن مقایسهٔ پیشنهادها</legend><p>وزن صحیح ۰ تا ۱۰؛ دست‌کم یکی مثبت باشد. همهٔ جلسه‌های فعلی ثابت‌اند.</p><div>{([['compactDays','کاهش زنگ خالی'],['spreadDays','توازن بار روزها'],['teacherPreferences','ترجیح زمانی دبیران']] as const).map(([key,label])=><div key={key}><label htmlFor={uid+"-"+key}>{label}</label><input id={uid+"-"+key} type="number" inputMode="numeric" min={0} max={10} step={1} required value={weights[key]} onChange={e=>setWeights(old=>({...old,[key]:e.target.value}))}/></div>)}</div></fieldset>
 {value.entries.length>=40&&<p className={styles.limit}>این جست‌وجو با جلسه‌های تازه تا سقف ۴۰ جلسهٔ طرح کار می‌کند؛ ویرایش دستی همچنان در دسترس است.</p>}
 {!selected.length&&!covered&&<p className={styles.hint}>حداقل یک درس با کسری ساعت و جلسهٔ مبنا را انتخاب کنید.</p>}
 {!validWeights&&<p className={styles.hint}>وزن‌ها باید صحیح، بین ۰ و ۱۰ و دست‌کم یکی مثبت باشد.</p>}
 <button type="submit" disabled={disabled||!ready||busy}>{busy?"در حال تکمیل هدف‌ها…":error?"تلاش مجدد برای تکمیل هدف":"پیشنهاد جلسه برای کسری ساعت"}</button>
 {busy&&<div className={styles.loading}><progress aria-label="جست‌وجوی تکمیل دقیق هدف‌ها"/><p>تقسیم مدت و زمان‌های سازگار بررسی می‌شوند؛ تغییر تنظیمات یا خروج از این بخش، درخواست قبلی را کنار می‌گذارد.</p></div>}
 </form>
 </>}
 {error&&<p role="alert" className={styles.error}>{error}</p>}
 {result&&!fresh&&<p className={styles.limit}>هدف‌ها، جلسهٔ مبنا، وزن‌ها یا پیش‌نویس تغییر کرده‌اند؛ دوباره پیشنهاد بگیرید.</p>}
 {fresh&&<section aria-label="پیشنهادهای تکمیل هدف هفتگی"><div className={styles.coverage}><h3>نتیجهٔ تکمیل هدف‌های انتخابی</h3><p role="status">{number(fresh.checked)} بررسی · {number(fresh.durationPlans)} تقسیم مدت بررسی‌شده · {number(fresh.evaluated)} ترکیب کاملِ متمایز</p><p>پیشنهادهای نمایش‌داده‌شده، کسری تمام درس‌های انتخابی را دقیق و بدون افزایش هدف پر می‌کنند. جلسه‌های فعلی جابه‌جا نمی‌شوند.</p></div>
 <p className={styles.hint}>{fresh.preferenceInstructors ? `${number(fresh.preferenceInstructors)} دبیر دارای ترجیح ثبت‌شده؛ دقیقهٔ تدریس بیرون از ترجیح برای هر دبیر جدا محاسبه می‌شود. هزینه شامل جلسه‌های ثابت هم هست.` : "برای دبیران این طرح ترجیح زمانی ثبت نشده است؛ این معیار خنثی است."} زمان آزاد همچنان قید قطعی است.</p>
 {fresh.limited&&<p className={styles.limit}>جست‌وجو محدود بوده است؛ تقسیم مدت یا زمان‌های بررسی‌نشده ممکن است مناسب‌تر باشند.</p>}
 {!fresh.items.length&&<div className={styles.empty}><h3>{fresh.status==="no_additions"?"هدف‌ها اکنون کسری ندارند":fresh.status==="needs_input"?"هدف هفتگیِ یکی از درس‌ها مشخص نیست":fresh.status==="blocked"?"ابتدا موانع جلسه‌های فعلی را برطرف کنید":"پیشنهاد کامل برای کسری ساعت پیدا نشد"}</h3><p>هدف، مدت‌های مجاز و موانع را بررسی کنید. نتیجهٔ ناقص اعمال نمی‌شود و نبود پیشنهاد، اثبات ناممکن‌بودن برنامه نیست.</p></div>}
 <ol role="list" className={styles.records}>{fresh.items.map((proposal,index)=><li key={index}><article><header><h3>پیشنهاد تکمیل {number(index+1)}</h3><p>هزینهٔ ترجیح‌ها: <strong>{number(proposal.cost)}</strong></p></header><dl><div><dt>جلسهٔ تازه</dt><dd>{number(proposal.entries.length)} <small>· {number(proposal.addedMinutes)} دقیقه تدریس</small></dd></div><div><dt>زنگ خالی بین جلسه‌ها</dt><dd>{number(proposal.gapMinutes)} <small>دقیقه</small></dd></div><div><dt>اختلاف بار روزها</dt><dd>{number(proposal.imbalanceMinutes)} <small>دقیقه</small></dd></div><div><dt>خارج از ترجیح دبیران</dt><dd>{number(proposal.preferenceMinutes)} <small>دقیقه‌ـ‌دبیر</small></dd></div></dl>
 <details><summary>جلسه‌های تازه و پوشش هدف</summary><ul role="list">{fresh.coverage.map(row=><li key={row.offeringId}><strong>{row.title}</strong><p>هدف {number(row.goalMinutes)} · تخصیص فعلی {number(row.assignedMinutes)} · افزودن {number(row.remainingMinutes)} دقیقه</p></li>)}{proposal.entries.map(entry=><li key={entry.id}><strong>{title(entry.offeringId)} · {entry.lessonKind==="practical"?"عملی":"نظری"}</strong><p>{when(entry)}</p><p>فضا: {title(entry.spaceId)} · دبیران: {entry.instructorIds.map(title).join("، ")}</p></li>)}</ul></details>
 <button type="button" className="secondary" disabled={disabled||busy} aria-label={"افزودن پیشنهاد تکمیل "+number(index+1)+" به پیش‌نویس"} onClick={()=>{if(result?.key!==current.current)return;const issue=onApply(proposal.entries);if(issue)setError(issue)}}>افزودن جلسه‌ها به پیش‌نویس</button></article></li>)}</ol>
 {fresh.blockers.length>0&&<details className={styles.method}><summary>موانع مشاهده‌شده در جست‌وجو</summary><ul>{fresh.blockers.map((issue,i)=><li key={i}>{issue.message}</li>)}</ul></details>}
 </section>}
 <details className={styles.method}><summary>روش تکمیل و حدود پیشنهادها</summary><div><p>کسری، هدف هفتگی منهای دقیقهٔ تدریس همهٔ جلسه‌های فعلی همان ارائه است. جلسه‌های تازه همگی از نوع درس و منابع جلسهٔ مبنای انتخاب‌شده‌اند؛ تقسیم نظری و عملی حدس زده نمی‌شود. هدف کل دوره، جای هدف هفتگی نمی‌نشیند.</p><p>تقسیم‌های دقیق با مدت‌های مجاز بررسی می‌شوند؛ مثلاً اگر ۱۲۰ دقیقهٔ پیوسته جا نشود، دو جلسهٔ ۶۰ دقیقه‌ای نیز می‌توانند بررسی شوند. تا سه ارائه، شش جلسهٔ تازه، هشت تقسیم مدت و ۶۴ بررسی زمان، در طرحی با مجموع حداکثر ۴۰ جلسه پشتیبانی می‌شود. همهٔ پیشنهادها کامل و مطابق checker هفتگی‌اند؛ جست‌وجو بهینه‌بودن یا ناممکن‌بودن را تضمین نمی‌کند.</p><p>هزینه، دقیقهٔ زنگ خالی × وزن کاهش فاصله، به‌علاوهٔ اختلاف بار روزها × وزن توازن است؛ دقیقه‌ـ‌دبیر خارج از ترجیح × وزن ترجیح زمانی دبیران نیز اضافه می‌شود؛ در هزینهٔ برابر، جلسهٔ کمتر اولویت دارد. این هزینه نمرهٔ کیفیت آموزشی نیست.</p><p>افزودن فقط پیش‌نویس مرورگر را تغییر می‌دهد. طرح را بررسی و ذخیره کنید؛ تعطیلی، استثنای تاریخ‌دار، تداخل هنرجویان و رزرو نهایی در پیش‌نمایش تاریخ‌دار و انتشار مستقل کنترل می‌شوند.</p></div></details>
 </section>;
}
