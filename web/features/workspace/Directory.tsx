"use client";

import { normalizeSearch } from "./search";
import Link from "next/link";
import { useRef, useState } from "react";
import { type Entry, entryIcon, groupIcons, prefetchIntent } from "./Navigation";
import { useRouter } from "next/navigation";
import { NavIcon } from "./NavIcon";

const keywords: Record<string, string> = {
  sms: "پیامک اعلان نوتیفیکیشن اطلاع‌رسانی",
  classroom: "تکلیف تکالیف نمره",
  tuition: "قسط پرداخت",
  attendance: "غیبت حضور غیاب",
  reports: "پیشرفت تحصیلی",
};

/* One-line card descriptions, keyed by the section path (last two segments
   first so calendar/weekly and attendance/daily stay distinct). */
const descriptions: Record<string, string> = {
  members: "نقش‌ها و مجوزهای سامانه",
  groups: "گروه‌بندی داوطلبان آزمون",
  academy: "دوره‌ها، کارآموزان و ثبت‌نام",
  education: "پایه‌ها، رشته‌ها و درس‌ها",
  instructors: "دبیران و سقف ساعت تدریس",
  resources: "کلاس‌ها، سالن‌ها و امکانات",
  teaching: "کلاس‌ها و نحوهٔ ارائهٔ هر درس",
  enrollment: "ثبت‌نام و انتخاب واحد هنرجویان",
  guardians: "اطلاعات و دسترسی اولیا",
  family: "وضعیت و گزارش فرزندان",
  sms: "پیام‌ها و اطلاع‌رسانی‌ها",
  tuition: "صورتحساب‌ها، اقساط و پرداخت‌ها",
  backup: "نسخهٔ پشتیبان و بازیابی داده‌ها",
  "online-class": "جلسه‌های زنده و ضبط‌ها",
  files: "جزوه‌ها و منابع اشتراکی",
  tasks: "وظیفه‌ها و پیگیری انجام آن‌ها",
  site: "محتوای صفحه‌های سایت",
  "site/messages": "پیام‌های رسیده از سایت",
  questions: "سؤال‌ها و دسته‌بندی بانک سؤال",
  exams: "آزمون‌ها و وضعیت برگزاری",
  "exam-schedule": "تاریخ و ساعت آزمون‌ها",
  marking: "تصحیح پاسخ‌ها و کارنامه",
  reviewing: "بازبینی نمره و اعتراض‌ها",
  calendar: "تعطیلی‌ها و مسدودی منابع",
  "calendar/sessions": "جلسه‌ها و برنامه‌ریزی آموزشی",
  "calendar/bells": "روزها و ساعت زنگ‌های مدرسه",
  "calendar/weekly": "برنامهٔ هفتگی همهٔ کلاس‌ها",
  "calendar/agenda": "جلسه‌ها و قرارهای شخصی",
  availability: "ساعت‌های آزاد برای تدریس",
  "attendance/daily": "وضعیت حضور امروز در یک نگاه",
  attendance: "ثبت و پیگیری حضور هنرجویان",
  classroom: "جلسه‌ها، تکالیف و نمره‌های درس‌ها",
  reports: "نمره، حضور و روند پیشرفت",
  deletions: "بازیابی اطلاعات حذف‌شده",
  regrading: "اصلاح کلید و بازتصحیح پاسخ‌ها",
  analysis: "تحلیل نتیجه و عملکرد آزمون",
};

function describe(href: string) {
  const parts = href.split("/").filter(Boolean);
  return (
    descriptions[parts.slice(-2).join("/")] ??
    descriptions[parts.at(-1)!] ??
    "ورود به این بخش میز کار"
  );
}

export function Directory({ entries, management }: { entries: Entry[]; management?: boolean }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [selected, select] = useState("آموزش و برنامه‌ریزی");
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

  const education = groups.get("آموزش و برنامه‌ریزی");
  if (management && education && !term) {
    const priority = ["/calendar/weekly", "/calendar/agenda", "/attendance/daily", "/attendance"];
    const first = priority.flatMap(suffix => education.filter(({ href }) => href.endsWith(suffix)));
    groups.set("آموزش و برنامه‌ریزی", [...first, ...education.filter(item => !first.includes(item))]);
  }
  const active = groups.has(selected) ? selected : groups.keys().next().value;

  function clear() {
    setQuery("");
    input.current?.focus();
  }

  return (
    <section
      className="dashboard-directory sections-v2"
      aria-labelledby="dashboard-directory-title"
    >
      <div className="dashboard-section-title sections-head">
        <div className="sections-head-copy">
          <h2 id="dashboard-directory-title">بخش‌های میز کار</h2>
          <p className="sections-subtitle">
            {management
              ? "همهٔ بخش‌های مدیریت، در یک نگاه و با یک جست‌وجو"
              : "بخش‌های در دسترس شما، در یک نگاه"}
          </p>
        </div>
        {searchable && (
          <div className="dashboard-search sections-search">
            <NavIcon name="search" />
            <input
              id="dashboard-section-search"
              ref={input}
              type="search"
              aria-label="جست‌وجو در بخش‌ها"
              placeholder="جست‌وجو در همهٔ بخش‌ها…"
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
      <p className="sections-status" role="status">
        {term &&
          (matches.length
            ? matches.length.toLocaleString("fa-IR") + " بخش پیدا شد"
            : "بخشی پیدا نشد. نام کوتاه‌تری را امتحان کنید.")}
      </p>
      <div className="dashboard-groups sections-groups">
        {management && !term && <div className="school-tabs sections-tabs" role="group" aria-label="گروه‌های میز کار">
          {Array.from(groups.keys(), group => <button type="button" key={group} aria-pressed={group === active}
            onClick={() => select(group)}><NavIcon name={groupIcons[group]} />{group}</button>)}
        </div>}
        {Array.from(groups, ([group, items]) => management && !term && active !== group ? null : (
          <section className="dashboard-group sections-group" key={group}>
            <h3 hidden={management && !term}>
              <NavIcon name={groupIcons[group]} />
              {group}
            </h3>
            <div className="sections-grid">
              {/* No prefetch: the directory lists every section, and prefetching
                  them all would flood a small server on dashboard load. */}
              {items.map((item) => (
                <Link className="section-card" key={item.href} href={item.href} prefetch={false} onMouseEnter={() => prefetchIntent(router, item.href)} onFocus={() => prefetchIntent(router, item.href)} onTouchStart={() => prefetchIntent(router, item.href)}>
                  <i className="section-tile" aria-hidden>
                    <NavIcon name={entryIcon(item.href)} />
                  </i>
                  <span className="section-card-copy">
                    <strong>{item.title}</strong>
                    <small>{describe(item.href)}</small>
                  </span>
                  <span className="section-card-arrow" aria-hidden>←</span>
                </Link>
              ))}
            </div>
          </section>
        ))}
      </div>
    </section>
  );
}
