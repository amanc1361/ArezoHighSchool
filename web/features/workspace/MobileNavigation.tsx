"use client";
import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Navigation, navigationPath, type Entry } from "./Navigation";

export function MobileNavigation({ items }: { items: Entry[] }) {
  const path = navigationPath(usePathname()),
    [open, setOpen] = useState(false);
  const current = items
    .filter((item) => path === item.href || path.startsWith(item.href + "/"))
    .sort((a, b) => b.href.length - a.href.length)[0];
  const second = current && current !== items[0] ? current : items[1];
  const primary = [items[0], second].filter((x): x is Entry => !!x);
  const others = items.filter(
    (item) => !primary.some((p) => p.href === item.href),
  );
  return (
    <>
      <Navigation items={primary} grouped={false} />
      {others.length > 0 && (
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
          <summary>بخش‌ها</summary>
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
          </div>
        </details>
      )}
    </>
  );
}
