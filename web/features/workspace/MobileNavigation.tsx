"use client";
import { useState } from "react";
import Link from "next/link";
import { Navigation, type Entry } from "./Navigation";
import { Logout } from "../identity/Logout";

import { workspaceShortcuts } from "./shortcuts";

export function MobileNavigation({ items, role }: { items: Entry[]; role: string }) {
  const [open, setOpen] = useState(false);
  const home = items[0];
  const primary = home ? [
    { ...home, title: "امروز" },
    ...workspaceShortcuts(items, role, home.href).map((item) => ({ ...item, title: item.shortTitle })),
  ] : [];
  const others = items.filter((item) => !primary.some((p) => p.href === item.href));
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
            <Navigation items={others} onNavigate={() => setOpen(false)} />
            <div className="workspace-mobile-account-links">
              <strong>حساب</strong>
              {home && <Link href={home.href + "/account"} onClick={() => setOpen(false)}>تغییر رمز عبور</Link>}
              <Link href="/login" onClick={() => setOpen(false)}>انتخاب مرکز دیگر</Link>
              <Link href="/" onClick={() => setOpen(false)}>بازگشت به سایت</Link>
              <Logout />
            </div>
          </div>
        </details>
      )}
    </>
  );
}
