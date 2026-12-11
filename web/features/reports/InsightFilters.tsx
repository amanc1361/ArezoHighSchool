"use client";
import {useState,useTransition} from "react";
import {useRouter} from "next/navigation";
import {PersianDateField} from "../../components/forms/PersianDateField";
import type {components} from "../identity/schema";
type Data=components["schemas"]["Insights"];
export function InsightFilters({data,path}:{data:Data;path:string}){
 const [q,Q]=useState(data.query),[busy,start]=useTransition(),router=useRouter();
 function field(key:"yearId"|"trackId"|"classId"|"student",label:string,options:Data["years"]){return <div><label htmlFor={"insight-"+key}>{label}</label><select id={"insight-"+key} value={q[key]} onChange={e=>Q({...q,[key]:e.target.value,...(key==="yearId"?{trackId:"",classId:"",student:""}:key==="trackId"?{classId:"",student:""}:key==="classId"?{student:""}:{})})}><option value="">همه</option>{options.map(o=><option key={o.id} value={o.id}>{o.title}</option>)}{q[key]&&!options.some(o=>o.id===q[key])&&<option value={q[key]}>انتخاب فعلی؛ بدون نتیجه</option>}</select></div>}
 return <form className="insight-filters" onSubmit={e=>{e.preventDefault();start(()=>router.push(path+"?"+new URLSearchParams(q)))}}><div className="insight-date-grid"><PersianDateField label="از تاریخ" value={q.startsOn} onChange={v=>Q({...q,startsOn:v})}/><PersianDateField label="تا تاریخ" value={q.endsOn} onChange={v=>Q({...q,endsOn:v})}/><button type="submit" disabled={busy}>{busy?"در حال دریافت…":"اعمال فیلترها"}</button></div><details className="insight-scope-filter"><summary>انتخاب سال تحصیلی، رشته، کلاس یا هنرجو</summary><div className="insight-filter-grid">{field("yearId","سال تحصیلی",data.years)}{field("trackId","رشته",data.trackOptions)}{field("classId","کلاس",data.classOptions)}{field("student","هنرجو",data.studentOptions)}</div></details><div className="insight-filter-actions"><a href={path+"?source="+q.source}>پاک‌کردن فیلترها</a><p>تاریخ‌ها شمسی‌اند؛ بازه حداکثر ۳۶۶ روز است.</p></div></form>
}
