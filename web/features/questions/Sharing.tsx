"use client";
import { useEffect, useState } from "react";
import type { components } from "../identity/schema";
import { useCommand } from "../classroom/useCommand";
import { CommandStatus } from "../classroom/CommandStatus";
type Version=components["schemas"]["QuestionVersion"];
export function QuestionSharing({center,value:current,disabled=false,onChange,onPendingChange}:{center:string;value:Version;disabled?:boolean;onChange:(value:Version)=>void;onPendingChange:(pending:boolean)=>void}){
 const [confirmed,setConfirmed]=useState(false),[notice,setNotice]=useState("");
 const cmd=useCommand();
 useEffect(()=>onPendingChange(cmd.busy||cmd.uncertain),[cmd.busy,cmd.uncertain,onPendingChange]);
 useEffect(()=>setConfirmed(false),[current.version,current.sharingRevision]);
 function accepted(v:Version|null){if(v){onChange(v);setConfirmed(false);setNotice(v.isPublic?"سؤال ذخیره‌شده برای دبیران این مرکز عمومی شد.":"دسترسی عمومی بانک سؤال لغو شد؛ نسخه‌های ثابت آزمون‌های منتشرشده حفظ می‌شوند.")}}
 return <section className="question-sharing" aria-label="حریم بانک سؤال">
  <div><h2>{current.isPublic?"این سؤال برای دبیران مرکز عمومی است":"این سؤال خصوصی است"}</h2><p>سؤال خصوصی فقط در بانک صاحب آن دیده می‌شود؛ نقش مدیر استثنا ندارد. عمومی‌کردن روی سؤال ذخیره‌شده اثر دارد؛ تغییرات ذخیره‌نشدهٔ فرم منتشر نمی‌شوند. تا زمان لغو اشتراک، نسخه‌های بعدیِ ذخیره‌شدهٔ همین سؤال هم عمومی‌اند.</p></div>
  {disabled&&<p>پیش از تغییر اشتراک، ویرایش سؤال را ذخیره و نتیجهٔ آن را مشخص کنید.</p>}
  {cmd.error&&!cmd.uncertain&&<p>اگر نسخهٔ سؤال یا اشتراک تغییر کرده است، ابتدا تغییرات فرم سؤال را ذخیره و سپس صفحه را بازخوانی کنید.</p>}
  <CommandStatus {...cmd} onRetry={async()=>accepted(await cmd.retry<Version>())} />
  {notice&&<p role="status">{notice}</p>}
  <label><input type="checkbox" checked={confirmed} disabled={disabled||cmd.busy||cmd.uncertain} onChange={(e)=>setConfirmed(e.target.checked)} />{current.isPublic?"لغو اشتراک عمومی این سؤال را تأیید می‌کنم.":"می‌خواهم این سؤال ذخیره‌شده در بانک عمومی دبیران همین مرکز قابل مشاهده باشد."}</label>
  <button type="button" disabled={disabled||!confirmed||cmd.busy||cmd.uncertain} onClick={async()=>accepted(await cmd.send<Version>(`/api/centers/${encodeURIComponent(center)}/questions/${current.id}/sharing`,{requestId:crypto.randomUUID(),expectedVersion:current.version,expectedRevision:current.sharingRevision,public:!current.isPublic}))}>{cmd.busy?"در حال ثبت…":current.isPublic?"لغو اشتراک عمومی":"نشر عمومی میان دبیران"}</button>
 </section>;
}
