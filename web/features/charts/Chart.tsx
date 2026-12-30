"use client";
import {useEffect,useId,useRef,useState} from "react";
import Link from "next/link";
import "./charts.css";
export type ChartPoint={id:string;label:string;value:number|null;count:number;total?:number;href?:string};
import {fa} from "./format";
export function Chart({title,description,points,unit="٪",kind="line",switchable=false}:{title:string;description:string;points:ChartPoint[];unit?:string;kind?:"line"|"bar";switchable?:boolean}){
 const id=useId(),host=useRef<HTMLDivElement>(null),[width,W]=useState(760),[mode,Mode]=useState(kind),[selected,Select]=useState(0),[keyboard,K]=useState(false);
 useEffect(()=>{const e=host.current;if(!e)return;const r=new ResizeObserver(([x])=>W(Math.max(240,x.contentRect.width)));r.observe(e);return()=>r.disconnect()},[]);
 const index=Math.min(selected,Math.max(0,points.length-1)),p=points[index],values=points.flatMap(p=>p.value===null?[]:[p.value]);
 const low=Math.min(0,...values),high=Math.max(unit==="٪"?100:1,...values),span=high-low||1,left=52,right=20,top=24,bottom=258,plot=Math.max(1,width-left-right);
 const x=(i:number)=>left+plot*(i+.5)/Math.max(1,points.length),y=(v:number)=>bottom-(v-low)/span*(bottom-top),base=y(0);
 const segments:string[]=[];let segment="";points.forEach((p,i)=>{if(p.value===null){if(segment)segments.push(segment);segment=""}else{segment+=(segment?" L":"M")+x(i)+","+y(p.value)}});if(segment)segments.push(segment);
 function inspect(clientX:number){K(false);const box=host.current?.getBoundingClientRect();if(box)Select(Math.max(0,Math.min(points.length-1,Math.floor(((clientX-box.left)-left)/plot*points.length))))}
 return <figure className="data-chart"><figcaption><div><h2 id={id+"-title"}>{title}</h2><p id={id+"-description"}>{description}</p></div>{switchable&&<div className="chart-switch" aria-label="شکل نمودار"><button type="button" aria-pressed={mode==="line"} onClick={()=>Mode("line")}>خطی</button><button type="button" aria-pressed={mode==="bar"} onClick={()=>Mode("bar")}>ستونی</button></div>}</figcaption>
 {!points.length?<div className="chart-empty"><strong>داده‌ای در این محدوده نیست</strong><p>منبع، بازه یا محدودهٔ آموزشی را تغییر دهید.</p></div>:<>
 <div ref={host} className="chart-plot" onPointerMove={e=>inspect(e.clientX)} onPointerDown={e=>inspect(e.clientX)}><svg viewBox={`0 0 ${width} 300`} role="img" aria-labelledby={id+"-title"} aria-describedby={id+"-description"}>
 <title>{`${title}؛ داده‌های دقیق در جدول زیر نمودار`}</title>
 {Array.from({length:5},(_,i)=>{const v=low+span*i/4;return <g key={i}><line className="chart-grid" x1={left} x2={width-right} y1={y(v)} y2={y(v)}/><text x={left-9} y={y(v)+5} textAnchor="end">{fa(v)}{unit}</text></g>})}
 <line className="chart-zero" x1={left} x2={width-right} y1={base} y2={base}/>
 {mode==="line"&&segments.map((d,i)=><path key={i} className="chart-line" d={d}/>)}
 {points.map((p,i)=><g key={p.id}>{p.value!==null&&(mode==="line"?<circle className={index===i?"chart-point is-selected":"chart-point"} cx={x(i)} cy={y(p.value)} r={index===i?6:4}/>:<rect className={index===i?"chart-column is-selected":"chart-column"} x={x(i)-Math.min(28,plot/points.length*.3)} y={Math.min(y(p.value),base)} width={Math.min(56,plot/points.length*.6)} height={Math.max(1,Math.abs(base-y(p.value)))} rx={3}/>)}{(points.length<=8||i%Math.ceil(points.length/6)===0)&&<text x={x(i)} y={282} textAnchor="middle">{fa(i+1)}</text>}</g>)}
 <line className="chart-cursor" x1={x(index)} x2={x(index)} y1={top} y2={bottom}/>
 </svg></div>
 <div className="chart-detail"><div aria-live={keyboard?"polite":"off"} aria-atomic="true"><span>نقطهٔ {fa(index+1)} از {fa(points.length)}</span><strong>{p.label}</strong><p><bdi>{p.value===null?"دادهٔ ناکافی":fa(p.value)+unit}</bdi> · {fa(p.count)} نمرهٔ معتبر{p.total!==undefined&&<> از {fa(p.total)} نتیجه</>}</p>{p.href&&<Link href={p.href}>مشاهدهٔ جزئیات</Link>}</div><div className="chart-step"><button type="button" aria-label="نقطهٔ قبلی نمودار" disabled={!index} onClick={()=>{K(true);Select(index-1)}}>قبلی</button><button type="button" aria-label="نقطهٔ بعدی نمودار" disabled={index>=points.length-1} onClick={()=>{K(true);Select(index+1)}}>بعدی</button></div></div>
 <details className="chart-table"><summary>مشاهدهٔ داده‌های نمودار</summary><div className="chart-table-scroll" tabIndex={0} role="region" aria-label={"جدول «"+title+"»"}><table><caption>{title}؛ مقادیر دقیق</caption><thead><tr><th scope="col">ردیف</th><th scope="col">عنوان</th><th scope="col">مقدار</th><th scope="col">نمرهٔ معتبر</th></tr></thead><tbody>{points.map((p,i)=><tr key={p.id}><td data-label="ردیف">{fa(i+1)}</td><th scope="row" data-label="عنوان">{p.href?<Link href={p.href}>{p.label}</Link>:p.label}</th><td data-label="مقدار">{p.value===null?"دادهٔ ناکافی":fa(p.value)+unit}</td><td data-label="نمرهٔ معتبر">{fa(p.count)}</td></tr>)}</tbody></table></div></details>
 </>}
 </figure>
}
export function ComparisonBars({title,description,points}:{title:string;description:string;points:ChartPoint[]}){
 const max=Math.max(100,...points.flatMap(p=>p.value===null?[]:[Math.abs(p.value)]));return <section className="comparison-chart"><h2>{title}</h2><p>{description}</p>{!points.length?<p className="chart-empty">هنوز داده‌ای برای مقایسه موجود نیست.</p>:<ul>{points.map(p=><li key={p.id}><div>{p.href?<Link href={p.href}>{p.label}</Link>:<strong>{p.label}</strong>}<bdi>{p.value===null?"دادهٔ ناکافی":fa(p.value)+"٪"}</bdi></div><div className="comparison-chart-track" aria-hidden="true">{p.value!==null&&<span className={p.value<0?"negative":""} style={{width:Math.abs(p.value)/max*100+"%"}}/>}</div><p>{fa(p.count)} نمرهٔ معتبر از {fa(p.total??p.count)} نتیجه{p.value!==null&&p.value<0&&" · مقدار منفی"}</p></li>)}</ul>}</section>
}
