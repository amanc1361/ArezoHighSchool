"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useSiteContent } from "./ContentProvider";
import { brandAssets, brands, scopedHref } from "./brands";
import { Icon } from "./Icon";

const brand = brands.arezo;


export function SchoolHeader() {
  const pathname = usePathname();
  const content = useSiteContent();
  const links = content.navigation.map(([href,title]) => [scopedHref(brand,href),title]);
  const identity=content.branding.identity;
  const [openedPath, setOpenedPath] = useState<string | null>(null);
  const open = openedPath === pathname;
  const header = useRef<HTMLElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const first = useRef<HTMLAnchorElement>(null);
  useEffect(() => setOpenedPath(null), [pathname]);
  useEffect(() => {
    if (!open) return;
    first.current?.focus();
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !header.current?.contains(event.target)) setOpenedPath(null);
    };
    const desktop = window.matchMedia("(min-width: 901px)");
    const closeOnDesktop = () => { if (desktop.matches) setOpenedPath(null); };
    document.addEventListener("pointerdown", outside);
    desktop.addEventListener("change", closeOnDesktop);
    return () => {
      document.removeEventListener("pointerdown", outside);
      desktop.removeEventListener("change", closeOnDesktop);
    };
  }, [open]);
  return <header ref={header} className="school-site-header" onKeyDown={(event) => {
    if (event.key === "Escape" && open) { setOpenedPath(null); toggle.current?.focus(); }
  }}>
    <div className="school-site-header-inner">
      <div className="school-site-identity">
        <Link className="school-site-wordmark" href={brand.root} aria-label="صفحهٔ اصلی هنرستان آرزو" onClick={() => setOpenedPath(null)}>
          <picture>
            {identity===brandAssets+"arezo-header.svg"&&<source media="(max-width: 700px)" srcSet={brandAssets + "arezo-header-mobile.svg"} />}
            <img src={identity} alt="هنرستان آرزو" width="690" height="102" fetchPriority="high" />
          </picture>
        </Link>
        <div className="school-site-account">
          <Link className="school-site-switch" href="/">تغییر مجموعه</Link>
          <Link className="school-site-login" href="/login/school"><Icon name="user" /><span>ورود به سامانه</span></Link>
        </div>
        <button ref={toggle} className="school-site-menu-toggle" type="button" aria-label={open ? "بستن فهرست" : "بازکردن فهرست صفحه‌ها"} aria-expanded={open} aria-controls="school-site-navigation" onClick={() => setOpenedPath(open ? null : pathname)}><Icon name="menu" /></button>
      </div>
      <nav id="school-site-navigation" className="school-site-navigation" data-open={open} aria-label="صفحه‌های هنرستان آرزو">
        {links.map(([href, title], index) => {
          const active = pathname === href || (href !== brand.root && pathname.startsWith(href + "/"));
          return <Link key={href} ref={index === 0 ? first : undefined} href={href} aria-current={active ? "page" : undefined} onClick={() => setOpenedPath(null)}>{title}</Link>;
        })}
      </nav>
    </div>
  </header>;
}
