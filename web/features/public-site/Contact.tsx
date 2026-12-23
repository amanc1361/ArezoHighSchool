"use client";
import { useState, type FormEvent } from "react";
import { useCommand } from "../classroom/useCommand";
import { CommandStatus } from "../classroom/CommandStatus";
import { useUnsavedChanges } from "../classroom/useUnsavedChanges";
import { usePublicBrand } from "./PublicScope";
import type { components } from "../identity/schema";
import { useSiteContent } from "./ContentProvider";
type Receipt=components["schemas"]["SiteMessageReceipt"];
export function Contact(){
 const {texts}=useSiteContent();
 const brand=usePublicBrand(),center=brand?.center||"school";
 const [value,setValue]=useState({name:"",email:"",phone:"",body:"",website:""}),[receipt,setReceipt]=useState<Receipt|null>(null),[notice,setNotice]=useState("");
 const command=useCommand(),locked=command.busy||command.uncertain;
 const dirty=Object.entries(value).some(([key,text])=>key!=="website"&&!!text);
 useUnsavedChanges(dirty||command.uncertain,setNotice);
 function accepted(v:Receipt|null){if(v){setReceipt(v);setValue({name:"",email:"",phone:"",body:"",website:""});setNotice("")}}
 async function submit(e:FormEvent){e.preventDefault();if(locked)return;accepted(await command.send<Receipt>(`/api/sites/${center}/messages`,{requestId:crypto.randomUUID(),...value}))}
 function change(key:keyof typeof value,text:string){setValue({...value,[key]:text});setReceipt(null);setNotice("")}
 return <form className="form" onSubmit={submit}>
  <fieldset className="public-contact-fields" disabled={locked}>
   <label>{texts.copy34.value}<input value={value.name} onChange={(e)=>change("name",e.target.value)} required minLength={2} maxLength={120} autoComplete="name"/></label>
   <label>{texts.copy35.value}<input type="email" value={value.email} onChange={(e)=>change("email",e.target.value)} required maxLength={254} autoComplete="email" dir="ltr"/></label>
   <label>شمارهٔ تماس (اختیاری)<input type="tel" value={value.phone} onChange={(e)=>change("phone",e.target.value)} maxLength={80} autoComplete="tel" dir="ltr"/></label>
   <label>{texts.copy36.value}<textarea value={value.body} onChange={(e)=>change("body",e.target.value)} required minLength={5} maxLength={5000} rows={6}/></label>
   <label className="contact-honeypot" aria-hidden="true">وب‌سایت<input value={value.website} onChange={(e)=>change("website",e.target.value)} tabIndex={-1} autoComplete="off"/></label>
   <button type="submit">{command.busy?"در حال ثبت…":texts.copy37.value}</button>
   {dirty&&<button type="button" className="btn outline" onClick={()=>{if(window.confirm("متن واردشده کنار گذاشته شود؟")){setValue({name:"",email:"",phone:"",body:"",website:""});setNotice("")}}}>پاک‌کردن فرم</button>}
  </fieldset>
  <CommandStatus {...command} onRetry={async()=>accepted(await command.retry<Receipt>())}/>
  {notice&&<p role="alert">{notice}</p>}
  {receipt&&<div role="status"><p>{texts.copy38.value}</p><p>کد ثبت: <bdi>{receipt.id}</bdi></p></div>}
 </form>;
}
