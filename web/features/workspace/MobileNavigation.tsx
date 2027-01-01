"use client";
import { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Navigation, entryIcon, prefetchIntent, type Entry } from "./Navigation";
import { NavIcon } from "./NavIcon";
import { Logout } from "../identity/Logout";
import { workspaceShortcuts } from "./shortcuts";
import { normalizeSearch } from "./search";

export function MobileNavigation({ items, role, center }: { items: Entry[]; role: string; center?: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const home = items[0];
  const primary = home ? [
    { ...home, title: "امروز" },
    ...workspaceShortcuts(items, role, home.href, center).map((item) => ({ ...item, title: item.shortTitle })),
  ] : [];
  // Only sections the user actually has access to ever reach this list:
  // `items` is built from the user's grants in workspaceEntries().
  const others = items.filter((item) => !primary.some((p) => p.href === item.href));
  const pathname = usePathname();
  const primaryActive = primary.some((item) => pathname === item.href || (item.href !== home?.href && pathname.startsWith(item.href + "/")));
  const moreActive = !primaryActive && !!home && pathname.startsWith(home.href + "/");
  const term = normalizeSearch(query);
  const visible = term
    ? others.filter((item) => normalizeSearch(item.title + " " + (item.group ?? "")).includes(term))
    : others;
  const groups = Array.from(new Set(visible.map((i) => i.group).filter(Boolean))) as string[];
  // Soft navigation like the sidebar. Tiles do not prefetch: opening the
  // sheet would otherwise fire a request per section on a weak connection;
  // the page skeleton covers the wait after the tap instead.
  const tile = (item: Entry) => (
    <Link key={item.href} href={item.href} prefetch={false} className="workspace-mobile-tile" onTouchStart={() => prefetchIntent(router, item.href)} onMouseEnter={() => prefetchIntent(router, item.href)} onClick={() => setOpen(false)}>
      <span className="workspace-mobile-tile-icon"><NavIcon name={entryIcon(item.href)} /></span>
      <span className="workspace-mobile-tile-title">{item.title}</span><span className="workspace-mobile-tile-chevron" aria-hidden="true">‹</span>
    </Link>
  );
  return (
    <>
      <Navigation items={primary} grouped={false} />
      <details
        className="workspace-mobile-sections"
        name="workspace-mobile-menu"
        open={open}
        onToggle={(e) => setOpen(e.currentTarget.open)}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            setOpen(false);
            event.currentTarget.querySelector("summary")?.focus();
          }
        }}
      >
        <summary aria-label="بیشتر" className={moreActive ? "m2-more-active" : undefined} aria-current={moreActive ? "page" : undefined}>
          <NavIcon name="more" />
          <span className="workspace-nav-title">بیشتر</span>
        </summary>
        <div>
          <span className="workspace-mobile-sheet-handle" aria-hidden="true" />
          <div className="workspace-mobile-menu-heading">
            <strong>بیشتر</strong>
            <button type="button" aria-label="بستن فهرست بخش‌ها" onClick={() => setOpen(false)}>×</button>
          </div>
          <div className="workspace-mobile-search">
            <input
              type="search"
              aria-label="جست‌وجو در بخش‌ها"
              placeholder="جستجو در بخش‌ها"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>
          {visible.length ? (
            term ? (
              <div className="workspace-mobile-grid">{visible.map(tile)}</div>
            ) : (
              groups.map((group) => (
                <section key={group} className="workspace-mobile-group">
                  <h3>{group}</h3>
                  <div className="workspace-mobile-grid">
                    {visible.filter((i) => i.group === group).map(tile)}
                  </div>
                </section>
              ))
            )
          ) : (
            <p className="workspace-mobile-empty">بخشی با این نام پیدا نشد.</p>
          )}
          <section className="workspace-mobile-group">
            <h3>حساب</h3>
            <div className="workspace-mobile-grid">
              {home && tile({ href: home.href + "/account", title: "پروفایل من" })}
            </div>
            <div className="workspace-mobile-account-links"><Logout icon={<NavIcon name="logout" />} /></div>
          </section>
        </div>
      </details>
    </>
  );
}
