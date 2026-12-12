"use client";
import {useEffect,useRef,useState} from "react";
import type {components} from "../identity/schema";
import type {WeeklyRange} from "./types";
import {WeeklyAvailability} from "./WeeklyAvailability";
import styles from "./preferences.module.css";
type Preferences=components["schemas"]["InstructorPreferences"];
export function InstructorPreferencesEditor({center,username,yearId,profileId,active,editable,onDirtyChange,onProfile}:{center:string;username:string;yearId:string;profileId:string;active:boolean;editable:boolean;onDirtyChange:(v:boolean)=>void;onProfile:()=>void}){
 const [saved,setSaved]=useState<Preferences|null>(null),[ranges,setRanges]=useState<WeeklyRange[]>([]),[loading,setLoading]=useState(false),[busy,setBusy]=useState(false),[stale,setStale]=useState(false),[message,setMessage]=useState(""),[retry,setRetry]=useState(0);
 const section=useRef<HTMLElement>(null),notice=useRef<HTMLParagraphElement>(null),request=useRef<string|null>(null),saving=useRef(false);
 const url=`/api/centers/${encodeURIComponent(center)}/education/instructors/${encodeURIComponent(username)}/preferences`;
 const dirty=!!saved&&JSON.stringify(ranges)!==JSON.stringify(saved.ranges);
 useEffect(()=>{onDirtyChange(dirty)},[dirty,onDirtyChange]);
 useEffect(()=>{
  if(!profileId)return;
  const controller=new AbortController();setLoading(true);setMessage("");
  fetch(url+"?yearId="+encodeURIComponent(yearId),{signal:controller.signal}).then(async r=>{const data=await r.json();if(!r.ok)throw Error(data.message||"خواندن ترجیح‌ها انجام نشد.");if(!controller.signal.aborted){setSaved(data);setRanges(data.ranges);setStale(false);request.current=null}}).catch(e=>{if(!controller.signal.aborted)setMessage(e.message||"ارتباط برقرار نشد؛ دوباره تلاش کنید.")}).finally(()=>{if(!controller.signal.aborted)setLoading(false)});
  return()=>controller.abort();
 },[profileId,url,yearId,retry]);
 function edit(v:WeeklyRange[]){setRanges(v);request.current=null;setMessage("")}
 async function save(){
  if(!saved||!editable||saving.current||stale||!active)return;
  if(!section.current?.closest("form")?.reportValidity())return;
  const invalid=Array.from({length:7},(_,day)=>ranges.filter(r=>r.day===day).toSorted((a,b)=>a.start-b.start)).some(items=>items.some((r,i)=>r.start<0||r.end>1440||r.end<=r.start||(i>0&&items[i-1].end>r.start)));
  if(invalid){setMessage("زمان پایان باید بعد از شروع باشد؛ بازه‌های هر روز نباید هم‌پوشانی داشته باشند.");requestAnimationFrame(()=>notice.current?.focus());return}
  saving.current=true;setBusy(true);setMessage("");request.current??=crypto.randomUUID();
  try{
   const response=await fetch(url,{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({requestId:request.current,expectedRevision:saved.revision,value:{yearId,ranges}}),signal:AbortSignal.timeout(20000)});
   const data=await response.json();if(!response.ok){setStale(response.status===409);throw Error(response.status===409?"ترجیح زمانی در پنجرهٔ دیگری تغییر کرده است؛ نسخهٔ ثبت‌شده را بازخوانی کنید.":data.message||"ذخیره انجام نشد؛ دوباره تلاش کنید.")}
   setSaved(data);setRanges(data.ranges);request.current=null;setMessage("ترجیح زمانی ذخیره شد؛ مشخصات تدریس و برنامهٔ منتشرشده تغییری نکردند.");
  }catch(e){setMessage(e instanceof Error?e.message:"تأیید ذخیره دریافت نشد؛ دوباره ذخیره را بزنید.")}
  finally{saving.current=false;setBusy(false)}
 }
 return <section ref={section} className={styles.editor} hidden={!active} aria-label="ترجیح زمانی دبیر">
 <h3>ساعت‌های ترجیحی تدریس</h3><p>این بازه‌ها برای همین سال تحصیلی‌اند و در مقایسهٔ پیشنهادهای مشترک و تکمیل هدف اثر دارند. زمان آزاد و سقف تدریس همچنان باید رعایت شوند.</p>
 <p className={styles.help}>بدون هیچ بازهٔ ثبت‌شده، این دبیر در مقایسه خنثی است. پس از ثبت اولین بازه، تدریس بیرون از بازه‌های ترجیحی در تمام روزهای هفته هزینه می‌گیرد. ساعت‌ها بر اساس منطقهٔ زمانی مرکز هستند.</p>
 {!profileId?<div><p>ابتدا مشخصات تدریس دبیر را برای این سال ذخیره کنید.</p><button type="button" onClick={onProfile}>تکمیل مشخصات تدریس</button></div>:<>
 {loading&&<p role="status">در حال خواندن ترجیح‌ها…</p>}
 {saved&&<><fieldset disabled={!active||!editable||busy||stale||loading}><legend>بازه‌های ترجیحی هفته</legend><WeeklyAvailability preference value={ranges} onChange={edit}/><button type="button" className="secondary" onClick={()=>edit([])}>پاک‌کردن همهٔ بازه‌ها</button></fieldset>
 <div className={styles.actions}>{editable&&<button type="button" disabled={busy||loading||stale} onClick={save}>{busy?"در حال ذخیره…":"ذخیرهٔ ترجیح زمانی"}</button>}{dirty&&!busy&&<button type="button" className="secondary" onClick={()=>{setRanges(saved.ranges);request.current=null;setMessage("")}}>برگرداندن تغییرات این بخش</button>}<span>{dirty?"تغییرات ذخیره نشده":saved.revision?`ثبت‌شده · نسخهٔ ${saved.revision.toLocaleString("fa")}`:"هنوز ترجیحی ثبت نشده است"}</span></div></>}
 <p ref={notice} tabIndex={-1} role="status">{message||(!editable?"ترجیح‌ها برای شما فقط قابل مشاهده‌اند.":"")}</p>
 {(!saved&&!loading||stale)&&<div className={styles.recovery}><p>{stale?"برای ادامه، نسخهٔ ثبت‌شده را بازخوانی کنید؛ تغییرات ذخیره‌نشدهٔ این بخش کنار گذاشته می‌شوند.":"می‌توانید خواندن ترجیح‌ها را دوباره امتحان کنید."}</p><button type="button" disabled={busy} onClick={()=>setRetry(v=>v+1)}>بازخوانی ترجیح‌های ثبت‌شده</button></div>}
 </>}
 </section>
}
