"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { BrandQuickLinks } from "./BrandHome";
import { brandAssets, brands, scopedHref, type Brand } from "./brands";
import { useSiteContent } from "./ContentProvider";
import { PublicScope } from "./PublicScope";

function BrandHeader({brand}:{brand:Brand}) {
  const content=useSiteContent();
  const [open,setOpen]=useState(false),menu=useRef<HTMLDivElement>(null),toggle=useRef<HTMLButtonElement>(null),first=useRef<HTMLAnchorElement>(null);
  useEffect(()=>{
    if(!open)return;
    first.current?.focus();
    const outside=(e:PointerEvent)=>{if(e.target instanceof Node&&!menu.current?.contains(e.target))setOpen(false)};
    document.addEventListener("pointerdown",outside);
    return()=>document.removeEventListener("pointerdown",outside);
  },[open]);
  const links=[...content.navigation.map(([href,title])=>[scopedHref(brand,href),title]),["/login/"+brand.center,"ورود به سامانه"],["/","تغییر مجموعه"]];
  return <>
    <header className={"brand-masthead brand-masthead-"+brand.key}>
      <Link href={brand.root} className="brand-masthead-art" aria-label={"صفحهٔ اصلی "+brand.title}>
        <picture>{content.branding.identity===brandAssets+brand.key+"-header.svg"&&<source media="(max-width: 700px)" srcSet={brandAssets+brand.key+"-header-mobile.svg"}/>}<img src={content.branding.identity} alt={brand.title} width={brand.key==="arezo"?690:884} height="102" fetchPriority="high"/></picture>
      </Link>
      <Link className="brand-login" href={"/login/"+brand.center}>ورود</Link>
    </header>
    <div className="brand-menu-bar" ref={menu} onKeyDown={(e)=>{if(e.key==="Escape"&&open){setOpen(false);toggle.current?.focus()}}}>
      <button ref={toggle} type="button" className="brand-menu-toggle" aria-label={"فهرست صفحه‌های "+brand.title} aria-expanded={open} aria-controls={"brand-menu-"+brand.key} onClick={()=>setOpen(!open)}>
        <img src={brandAssets+brand.key+"-symbol.svg"} alt="" width="27" height="35"/>
        <svg viewBox="0 0 48 32" width="46" height="32" aria-hidden="true"><path d="M1 4h46M1 16h46M1 28h46" fill="none" stroke="currentColor" strokeWidth="4"/></svg>
      </button>
      <nav id={"brand-menu-"+brand.key} className="brand-menu-panel" hidden={!open} aria-label={"صفحه‌های "+brand.title}>
        {links.map(([href,title],i)=><Link key={href} ref={i===0?first:undefined} href={href} onClick={()=>setOpen(false)}>{title}</Link>)}
      </nav>
    </div>
  </>;
}
function BrandFooter({brand}:{brand:Brand}) {
  const content=useSiteContent();
  const logo=content.branding.logo;
  return <footer className={"brand-footer brand-footer-"+brand.key+(brand.key==="arezo"?" school-site-footer":"")}>
    <Link className="brand-footer-logo" href={brand.root} aria-label={"صفحهٔ اصلی "+brand.title}><picture>{brand.key==="arezo"&&logo===brandAssets+"arezo-footer-desktop.svg"&&<source media="(max-width: 700px)" srcSet={brandAssets+"arezo-footer.svg"}/>}<img src={logo} alt={brand.title} width={brand.key==="arezo"?68:135} height={brand.key==="arezo"?99:90}/></picture></Link>
    {brand.key==="arezo"?<BrandQuickLinks brand={brand} className="brand-footer-links"/>:<Link className="brand-footer-copy" href={brand.root+"/programs"}><img src={brandAssets+"mahour-footer-copy.svg"} alt="کلاس‌های آزمون عملی کنکور هنر؛ طراحی صنعتی، طراحی لباس، هنرهای نمایشی، گرافیک، نقاشی، عکاسی و موسیقی" width="465" height="58"/></Link>}
  </footer>;
}
export function PublicFrame({children}:{children:ReactNode}) {
  const pathname=usePathname(),key=pathname.split("/")[1];
  const brand=key==="mahour"?brands.mahour:brands.arezo;
  if(pathname==="/")return <main id="main">{children}</main>;
  const schoolHome=pathname==="/arezo"||pathname==="/arezo/";
  return <PublicScope brand={brand}><div className={"public-branded public-branded-"+brand.key+(schoolHome?" public-branded-school-home":"")}>
    <a className="brand-skip" href="#main">رفتن به محتوا</a>
    <BrandHeader key={brand.key} brand={brand}/>
    <main id="main">{children}</main>
    <BrandFooter brand={brand}/>
  </div></PublicScope>;
}
