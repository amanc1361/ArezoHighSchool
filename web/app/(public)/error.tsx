"use client";
import Link from "next/link";
export default function PublicError({reset}:{reset:()=>void}){
 return <main className="inner section"><h1>دریافت اطلاعات این مجموعه ممکن نشد</h1><p>دوباره تلاش کنید یا به صفحهٔ انتخاب مجموعه برگردید.</p><div className="actions"><button className="btn primary" type="button" onClick={reset}>تلاش دوباره</button><Link className="btn outline" href="/">انتخاب مجموعه</Link></div></main>;
}
