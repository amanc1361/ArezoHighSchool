"use client";
import { useEffect, useState, type FormEvent } from "react";
import { api } from "../notifications/types";
import { useCommand } from "../classroom/useCommand";
import { CommandStatus } from "../classroom/CommandStatus";
import { Pagination } from "../../components/navigation/Pagination";
import type { components } from "./schema";
type Message=components["schemas"]["SiteMessage"];
type Page=components["schemas"]["SiteMessagePage"];
const labels:Record<string,string>={new:"جدید",read:"خوانده‌شده",closed:"پیگیری بسته‌شده"};
export function SiteMessages({center}:{center:string}){
 const root=`/api/centers/${encodeURIComponent(center)}/site-messages`;
 const [page,setPage]=useState(1),[state,setState]=useState("new"),[q,setQ]=useState(""),[query,setQuery]=useState(""),[data,setData]=useState<Page|null>(null),[error,fail]=useState(""),[busy,setBusy]=useState(false),[revision,reload]=useState(0);
 const command=useCommand(),locked=busy||command.busy||command.uncertain;
 useEffect(()=>{const abort=new AbortController();setBusy(true);setData(null);fail("");api<Page>(root+"?"+new URLSearchParams({page:String(page),state,q:query}),{signal:abort.signal}).then((v)=>{if(!abort.signal.aborted)setData(v)}).catch((e)=>{if(!abort.signal.aborted)fail(e.message)}).finally(()=>{if(!abort.signal.aborted)setBusy(false)});return()=>abort.abort()},[root,page,state,query,revision]);
 function search(e:FormEvent){e.preventDefault();setQuery(q.trim());setPage(1);reload((n)=>n+1)}
 async function act(message:Message,next:string){if(locked)return;const result=await command.send<{ok:boolean}>(root+"/"+message.id,{requestId:crypto.randomUUID(),expectedRevision:message.revision,state:next});if(result)reload((n)=>n+1)}
 return <section className="site-message-inbox">
  <form onSubmit={search}><fieldset disabled={locked}><label>جست‌وجو در پیام‌ها<input value={q} maxLength={100} onChange={(e)=>setQ(e.target.value)}/></label><label>وضعیت<select value={state} onChange={(e)=>{setState(e.target.value);setPage(1)}}><option value="">همه</option>{Object.entries(labels).map(([v,t])=><option key={v} value={v}>{t}</option>)}</select></label><button>جست‌وجو</button><button type="button" onClick={()=>reload((n)=>n+1)}>بازخوانی</button></fieldset></form>
  {busy&&<p role="status">در حال دریافت پیام‌های دفتر…</p>}{error&&<p role="alert">{error}</p>}
  <CommandStatus {...command} onRetry={async()=>{if(await command.retry<{ok:boolean}>())reload((n)=>n+1)}}/>
  {data&&<><p>{data.total.toLocaleString("fa")} پیام</p>{data.items.map((message)=><article key={message.id} className="site-message-item"><header><strong>{message.name}</strong><span>{labels[message.state]}</span><time dateTime={message.createdAt}>{new Date(message.createdAt).toLocaleString("fa-IR",{timeZone:"Asia/Tehran"})}</time></header><p><bdi>{message.email}</bdi>{message.phone&&<> · <bdi>{message.phone}</bdi></>}</p><details><summary>متن پیام و کد ثبت</summary><p className="site-message-body">{message.body}</p><small><bdi>{message.id}</bdi></small></details><div className="site-message-actions">{Object.entries(labels).filter(([v])=>v!==message.state).map(([next,title])=><button key={next} type="button" disabled={locked} onClick={()=>void act(message,next)}>تغییر به {title}</button>)}</div></article>)}{!data.items.length&&<p>پیامی با این شرایط وجود ندارد.</p>}<Pagination page={data.page} total={data.total} size={data.pageSize} disabled={locked} onChange={setPage} label="صفحه‌بندی پیام‌های سایت"/></>}
 </section>;
}
