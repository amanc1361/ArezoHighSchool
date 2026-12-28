"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import type { components } from "../identity/schema";
import { api, audiences, date } from "./types";
import { Pagination } from "../../components/navigation/Pagination";
import { useCommand } from "../classroom/useCommand";
import { CommandStatus } from "../classroom/CommandStatus";
import { useUnsavedChanges } from "../classroom/useUnsavedChanges";
import { normalizeSearch } from "../workspace/search";
import styles from "./approval.module.css";
type Page = components["schemas"]["NotificationApprovalPage"];
type Recipient = components["schemas"]["NotificationApprovalRecipient"];
type Detail = components["schemas"]["NotificationApprovalDetail"];
export function ApprovalQueue({ center }: { center: string }) {
 const root = `/api/centers/${encodeURIComponent(center)}/notifications/approvals`;
 const [page, setPage] = useState(1), [data, setData] = useState<Page | null>(null), [detail, setDetail] = useState<Detail | null>(null);
 const [selected, setSelected] = useState<Set<string>>(new Set()), [search, setSearch] = useState(""), [recipientPage, setRecipientPage] = useState(1);
 const [busy, setBusy] = useState(false), [error, fail] = useState(""), [refresh, reload] = useState(0), [confirm, setConfirm] = useState(false), [reason, setReason] = useState("");
 const cmd = useCommand();
 const [decision,setDecision]=useState<"approve"|"delete"|null>(null),[notice,setNotice]=useState("");
 const heading=useRef<HTMLHeadingElement>(null),queueHeading=useRef<HTMLHeadingElement>(null),decisionHeading=useRef<HTMLHeadingElement>(null);
 useEffect(()=>{if(decision)decisionHeading.current?.focus()},[decision]);
 const locked = busy || cmd.busy || cmd.uncertain;
 const dirty = !!detail && selected.size !== detail.items.length;
 useUnsavedChanges(dirty || !!reason.trim() || cmd.uncertain, fail);
 useEffect(() => {
  const abort = new AbortController();setData(null);fail("");
  api<Page>(root + "?page=" + page,{signal:abort.signal}).then((v)=>{if(!abort.signal.aborted)setData(v)}).catch((e)=>{if(!abort.signal.aborted)fail(e.message)});
  return ()=>abort.abort();
 },[root,page,refresh]);
 async function open(id:string) {
  if(locked)return;setBusy(true);fail("");
  try {const v=await api<Detail>(root+"/"+id);setDetail(v);setDecision(null);setNotice("");requestAnimationFrame(()=>heading.current?.focus());setSelected(new Set(v.items.map((r)=>r.id)));setConfirm(false);setSearch("");setRecipientPage(1);setReason("");}
  catch(e){fail(e instanceof Error?e.message:"پیام دریافت نشد.")}finally{setBusy(false)}
 }
 function done(){setNotice("تصمیم ثبت شد؛ ارسال فقط برای موارد تأییدشده و پس از بررسی دوبارهٔ اعتبار انجام می‌شود.");setDecision(null);setDetail(null);setSelected(new Set());setConfirm(false);setReason("");reload((n)=>n+1);requestAnimationFrame(()=>queueHeading.current?.focus())}
 async function decide(action:"approve"|"delete") {
  if(!detail||locked||!confirm||decision!==action||shortReason)return;
  const command:components["schemas"]["NotificationApprovalDecision"]={requestId:crypto.randomUUID(),token:detail.token,action,selectedIds:[...selected],reason:reason.trim()||(action==="approve"?"بازبینی گیرندگان و تأیید ارسال":"حذف پیام از صف تأیید")};
  const result=await cmd.send<{ok:boolean}>(root+"/"+detail.id,command);
  if(result)done();
 }
 const groups = useMemo(()=>{
  const rows=new Map<string,Recipient[]>();
  for(const r of detail?.items||[]){const key=[r.accountId,r.audience,r.subjectId].join(":");rows.set(key,[...(rows.get(key)||[]),r])}
  return [...rows.entries()].map(([key,items])=>({key,items,person:items[0]}));
 },[detail]);
 const visible=groups.filter((g)=>normalizeSearch(g.person.name+" "+g.person.subject+" "+(audiences[g.person.audience]||"")).includes(normalizeSearch(search)));
 function toggle(ids:string[],checked:boolean){setSelected((old)=>{const next=new Set(old);for(const id of ids){if(checked)next.add(id);else next.delete(id)}return next});setConfirm(false);setDecision(null)}
 const shortReason=!!reason.trim()&&[...reason.trim()].length<3;
 const recipientCount=groups.filter((g)=>g.items.some((r)=>selected.has(r.id))).length;
 return <section className={styles.queue} aria-label="پیام‌های در انتظار تأیید">
  <h2 ref={queueHeading} tabIndex={-1}>پیام‌های در انتظار تأیید</h2>
  <p>تا پیش از تأیید، هیچ پیامک یا اعلانِ این پیام‌ها به گیرنده ارسال نمی‌شود.</p>
  {error&&<p role="alert">{error}</p>}
  {notice&&<p role="status">{notice}</p>}
  <CommandStatus {...cmd} onRetry={async()=>{if(await cmd.retry<{ok:boolean}>())done()}} />
  {detail ? <>
   <div className={styles.heading}><h3 ref={heading} tabIndex={-1}>بازبینی پیام و گیرندگان</h3><button type="button" disabled={locked||dirty||!!reason.trim()} onClick={()=>setDetail(null)}>بازگشت به صف</button><button type="button" disabled={locked} onClick={()=>{if((!dirty&&!reason.trim())||window.confirm("انتخاب‌ها و یادداشت محلی کنار گذاشته شوند و پیام دوباره خوانده شود؟"))void open(detail.id)}}>بازخوانی پیام</button></div>
   {!detail.items.length?<p>این پیام دیگر در انتظار تأیید نیست. به صف برگردید.</p>:<>
    <div className={styles.preview}><strong>{detail.items[0].title}</strong><p>{detail.items[0].body}</p><small>ممکن است متن پیام هر گیرنده یا کانال متفاوت باشد؛ متن دقیق در ردیف گیرنده در دسترس است.</small></div>
    <div className={styles.tools}>
     <label>جست‌وجو در همهٔ گیرندگان<input type="search" value={search} disabled={locked} onChange={(e)=>{setSearch(e.target.value);setRecipientPage(1)}} /></label>
     <button type="button" disabled={locked} onClick={()=>toggle(detail.items.map((r)=>r.id),true)}>انتخاب همهٔ گیرندگان</button>
     <button type="button" disabled={locked} onClick={()=>toggle(detail.items.map((r)=>r.id),false)}>برداشتن انتخاب همه</button>
    </div>
    <p role="status">{recipientCount.toLocaleString("fa")} گیرنده · {selected.size.toLocaleString("fa")} ارسال انتخاب‌شده از {detail.items.length.toLocaleString("fa")}؛ انتخاب‌ها در همهٔ صفحه‌های گیرندگان حفظ می‌شوند.</p>
    <ul className={styles.recipients}>{visible.slice((recipientPage-1)*20,recipientPage*20).map(({key,items,person})=><li key={key}>
     <label><input type="checkbox" disabled={locked} checked={items.every((r)=>selected.has(r.id))} onChange={(e)=>toggle(items.map((r)=>r.id),e.target.checked)} /><span><strong>{person.name}</strong><small>{audiences[person.audience]||person.audience}{person.subject?" · برای "+person.subject:""}</small></span></label>
     <span>{items.map((r)=>r.channel==="sms"?"پیامک":r.channel==="push"?"پوش":"اعلان").join("، ")}</span>
     <details><summary>متن دقیق پیام</summary>{items.map((r)=><div key={r.id}><strong>{r.channel==="sms"?"پیامک":r.channel==="push"?"پوش":"اعلان"}: {r.title}</strong><p>{r.body}</p><small>پایان اعتبار: {date(r.expiresAt)}</small></div>)}</details>
     <button type="button" disabled={locked||items.every((r)=>!selected.has(r.id))} onClick={()=>toggle(items.map((r)=>r.id),false)}>کنار گذاشتن گیرنده</button>
    </li>)}</ul>
    {!visible.length&&<p>گیرنده‌ای با این جست‌وجو پیدا نشد.</p>}
    <Pagination page={recipientPage} total={visible.length} size={20} label="صفحه‌بندی گیرندگان پیام" disabled={locked} onChange={setRecipientPage} />
    <label>یادداشت تصمیم (اختیاری)<input value={reason} disabled={locked} minLength={3} maxLength={500} onChange={(e)=>{setReason(e.target.value);setConfirm(false)}} /></label>
    {shortReason&&<p role="alert">یادداشت را دست‌کم سه نویسه بنویسید یا آن را خالی بگذارید.</p>}
    <div className={styles.actions}>
     <button type="button" disabled={locked||!selected.size} onClick={()=>{setDecision("approve");setConfirm(false)}}>ادامهٔ ارسال موارد انتخاب‌شده</button>
     <button type="button" disabled={locked} onClick={()=>{setDecision("delete");setConfirm(false)}}>حذف کل پیام از صف تأیید</button>
     <button type="button" disabled={locked} onClick={()=>{setSelected(new Set(detail.items.map((r)=>r.id)));setConfirm(false);setDecision(null);setReason("")}}>بازنشانی انتخاب‌ها</button>
    </div>
    {decision&&<section className={styles.decision} aria-label="تأیید نهایی تصمیم">
     <h4 ref={decisionHeading} tabIndex={-1}>{decision==="delete"?"حذف کل پیام":"تأیید ارسال انتخاب‌ها"}</h4>
     <p>{decision==="delete"?"همهٔ گیرندگان این پیام کنار گذاشته می‌شوند و هیچ‌یک ارسال نمی‌شوند؛ تیک‌های فهرست در این تصمیم اثری ندارند.":`${recipientCount.toLocaleString("fa")} گیرنده با ${selected.size.toLocaleString("fa")} ارسال تأیید می‌شوند؛ ${(detail.items.length-selected.size).toLocaleString("fa")} ارسال بدون تیک لغو می‌شوند.`}</p>
     <label className={styles.confirm}><input type="checkbox" checked={confirm} disabled={locked} onChange={(e)=>setConfirm(e.target.checked)} />{decision==="delete"?"حذف کامل این پیام از صف را تأیید می‌کنم.":"متن و گیرندگان را بررسی کردم و ارسال فقط موارد انتخاب‌شده را تأیید می‌کنم."}</label>
     <div className={styles.actions}><button type="button" disabled={locked||!confirm||shortReason} onClick={()=>void decide(decision)}>{decision==="delete"?"ثبت حذف کل پیام":"ثبت تأیید و ورود به صف ارسال"}</button><button type="button" disabled={locked} onClick={()=>{setDecision(null);setConfirm(false)}}>بازگشت به بازبینی</button></div>
    </section>}
    <p>حذف یا کنارگذاشتن، سابقهٔ تصمیم را پاک نمی‌کند. پس از تأیید، اعتبار گیرنده و پیام پیش از ارسال دوباره بررسی می‌شود.</p>
   </>}
  </>:<>
   {!data&&!error&&<p role="status">در حال دریافت صف تأیید…</p>}
   {error&&<button type="button" onClick={()=>reload((n)=>n+1)}>دریافت دوباره</button>}
   {data&&<><div className={styles.heading}><p>{data.total.toLocaleString("fa")} پیام در انتظار تأیید</p><button type="button" disabled={locked} onClick={()=>reload((n)=>n+1)}>بازخوانی صف</button></div><ul className={styles.events}>{data.items.map((item)=><li key={item.id}><div><strong>{item.title}</strong><p>{date(item.createdAt)} · {item.recipients.toLocaleString("fa")} مخاطب · {item.deliveries.toLocaleString("fa")} ارسال</p></div><button type="button" disabled={locked} onClick={()=>void open(item.id)}>بازبینی و تأیید</button></li>)}</ul>{!data.items.length&&<p>پیامی در انتظار تأیید نیست.</p>}<Pagination page={data.page} total={data.total} size={data.pageSize} disabled={locked} onChange={setPage} label="صفحه‌بندی پیام‌های در انتظار تأیید" /></>}
  </>}
 </section>;
}
