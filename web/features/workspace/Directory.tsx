"use client";

import { normalizeSearch } from "./search";
import Link from "next/link";
import { useRef, useState } from "react";
import { type Entry, groupIcons } from "./Navigation";
import { NavIcon } from "./NavIcon";

const keywords: Record<string, string> = {
  sms: "پیامک اعلان نوتیفیکیشن اطلاع‌رسانی",
  classroom: "تکلیف تکالیف نمره",
  tuition: "قسط پرداخت",
  attendance: "غیبت حضور غیاب",
  reports: "پیشرفت تحصیلی",
};

export function Directory({ entries }: { entries: Entry[] }) {
  const [query, setQuery] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const searchable = entries.length > 6;
  const term = searchable ? normalizeSearch(query) : "";
  const matches = term
    ? entries.filter(({ title, href, group }) =>
        [title, group, keywords[href.split("/").at(-1)!]].some(
          (label) => label && normalizeSearch(label).includes(term),
        ),
      )
    : entries;
  const groups = new Map<string, Entry[]>();
  for (const entry of matches) {
    if (!entry.group) continue;
    const items = groups.get(entry.group) ?? [];
    items.push(entry);
    groups.set(entry.group, items);
  }

  function clear() {
    setQuery("");
    input.current?.focus();
  }

  return (
    <section
      className="dashboard-directory"
      aria-labelledby="dashboard-directory-title"
    >
      <div className="dashboard-section-title">
        <h2 id="dashboard-directory-title">بخش‌های میز کار</h2>
        {searchable && (
          <div className="dashboard-search">
            <NavIcon name="search" />
            <input
              id="dashboard-section-search"
              ref={input}
              type="search"
              aria-label="جست‌وجو در بخش‌ها"
              placeholder="جست‌وجو در بخش‌ها"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape") clear();
              }}
            />
            {query && (
              <button
                type="button"
                onClick={clear}
                aria-label="پاک کردن جست‌وجو"
              >
                ×
              </button>
            )}
          </div>
        )}
      </div>
      <p role="status">
        {term &&
          (matches.length
            ? matches.length.toLocaleString("fa-IR") + " بخش پیدا شد"
            : "بخشی پیدا نشد. نام کوتاه‌تری را امتحان کنید.")}
      </p>
      <div className="dashboard-groups">
        {Array.from(groups, ([group, items]) => (
          <section className="dashboard-group" key={group}>
            <h3>
              <NavIcon name={groupIcons[group]} />
              {group}
            </h3>
            <div>
              {items.map((item) => (
                <Link key={item.href} href={item.href}>
                  <span>{item.title}</span>
                  <span aria-hidden>←</span>
                </Link>
              ))}
            </div>
          </section>
        ))}
      </div>
    </section>
  );
}
