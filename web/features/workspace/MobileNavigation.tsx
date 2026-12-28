"use client";
import { useState } from "react";
import { Navigation, type Entry } from "./Navigation";
import { Logout } from "../identity/Logout";

import { workspaceShortcuts } from "./shortcuts";
import { normalizeSearch } from "./search";

export function MobileNavigation({ items, role }: { items: Entry[]; role: string }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const home = items[0];
  const primary = home ? [
    { ...home, title: "امروز" },
    ...workspaceShortcuts(items, role, home.href).map((item) => ({ ...item, title: item.shortTitle })),
  ] : [];
  const others = items.filter((item) => !primary.some((p) => p.href === item.href));
  const term = normalizeSearch(query);
  const visible = term
    ? others.filter((item) => normalizeSearch(item.title + " " + (item.group ?? "")).includes(term))
    : others;
  return (
    <>
      <Navigation items={primary} grouped={false} />
      {(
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
          <summary>بیشتر</summary>
          <div>
            <div className="workspace-mobile-menu-heading">
              <strong>بخش‌های سامانه</strong>
              <button
                type="button"
                aria-label="بستن فهرست بخش‌ها"
                onClick={() => setOpen(false)}
              >
                ×
              </button>
            </div>
            <div className="workspace-mobile-search">
              <input
                type="search"
                aria-label="جست‌وجو در بخش‌ها"
                placeholder="جست‌وجو در بخش‌ها…"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </div>
            {visible.length ? (
              <Navigation items={visible} grouped={!term} onNavigate={() => setOpen(false)} />
            ) : (
              <p className="workspace-mobile-empty">بخشی با این نام پیدا نشد.</p>
            )}
            <div className="workspace-mobile-account-links">
              <strong>حساب</strong>
              {home && <a href={home.href + "/account"} onClick={() => setOpen(false)}>پروفایل من</a>}
              <a href="/login" onClick={() => setOpen(false)}>انتخاب مرکز دیگر</a>
              <a href="/" onClick={() => setOpen(false)}>بازگشت به سایت</a>
              <Logout />
            </div>
          </div>
        </details>
      )}
    </>
  );
}
