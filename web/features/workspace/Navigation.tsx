"use client";
import { useEffect, useState } from "react";
import Link, { useLinkStatus } from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { NavIcon } from "./NavIcon";
export function navigationPath(path: string) {
  return path
    .replace(/\/attempts\/[^/]+(?:\/result)?$/, "/exams")
    .replace(/\/calendar\/(?:publications|changes)\/.*$/, "/calendar/weekly");
}
export type Entry = { href: string; title: string; group?: string };
export const groupIcons: Record<string, string> = {
  "کاربران و دسترسی‌ها": "users",
  "آموزش و برنامه‌ریزی": "education",
  "هنرجویان و خانواده": "students",
  "سنجش و آزمون": "exam",
  "مدیریت سامانه": "settings",
};
const mobileIcons: Record<string, string> = {
  classroom: "education", attendance: "checked", "attendance/daily": "checked",
  "calendar/agenda": "calendar", exams: "exam", "exam-schedule": "calendar", family: "students",
  tuition: "card", files: "folder", reports: "award", members: "users", tasks: "checked",
  sms: "message", backup: "backup", "online-class": "video", site: "site", "site/messages": "message",
  questions: "question", marking: "notebook", reviewing: "search", analysis: "chart",
  education: "book", instructors: "users", resources: "settings", teaching: "education",
  enrollment: "checked", guardians: "students", groups: "users", academy: "education",
  calendar: "calendar", "calendar/sessions": "calendar", "calendar/bells": "bell",
  "calendar/weekly": "calendar", availability: "clock", deletions: "trash", regrading: "exam",
  account: "user",
};
export function entryIcon(href: string) {
  const parts = href.split("/").filter(Boolean);
  return mobileIcons[parts.slice(-2).join("/")] ?? mobileIcons[parts.at(-1)!] ?? "home";
}
const NO_PREFETCH = ["/backup", "/deletions", "/site", "/site/messages", "/analysis", "/regrading"];
export function noPrefetch(href: string) {
  return NO_PREFETCH.some((suffix) => href.endsWith(suffix));
}
// Full-route prefetch on intent. The default Link prefetch for a dynamic
// route only loads the shell down to the loading boundary, so the click
// still waited for the whole page and flashed a skeleton for ~300ms —
// which reads as a page refresh. Hover/focus/touch intent and idle
// prefetch of the primary items load the full RSC payload into the router
// cache (staleTimes.static), so the click renders from memory.
const intentPrefetched = new Map<string, number>();
export function prefetchIntent(
  router: ReturnType<typeof useRouter>,
  href: string,
) {
  if (noPrefetch(href)) return;
  const now = Date.now();
  if (now - (intentPrefetched.get(href) ?? 0) < 45_000) return;
  intentPrefetched.set(href, now);
  router.prefetch(href, { kind: "full" });
}
function PendingMark() {
  const { pending } = useLinkStatus();
  return <span className="perf-nav-pending" data-pending={pending || undefined} aria-hidden="true" />;
}
export function Navigation({
  items,
  grouped = true,
  onNavigate,
}: {
  items: Entry[];
  grouped?: boolean;
  onNavigate?: () => void;
}) {
  const router = useRouter();
  const path = navigationPath(usePathname()),
    current = items
      .filter((item) => path === item.href || (item.group !== undefined && path.startsWith(item.href + "/")))
      .sort((a, b) => b.href.length - a.href.length)[0],
    activeGroup = current?.group,
    [expanded, Expand] = useState<string | undefined>(activeGroup),
    // Instant active state: highlight the clicked item before the route lands.
    [pendingHref, setPendingHref] = useState<string | undefined>(undefined);
  useEffect(() => Expand(activeGroup), [path, activeGroup]);
  useEffect(() => setPendingHref(undefined), [path]);
  // Idle-prefetch the primary (bottom-nav) items one by one so a tap
  // renders from the router cache. Staggered and skipped on save-data /
  // slow connections so a small server never gets a prefetch storm.
  useEffect(() => {
    if (grouped) return;
    const conn = (navigator as { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
    if (conn?.saveData || /(^|-)2g$/.test(conn?.effectiveType ?? "")) return;
    const timers: ReturnType<typeof setTimeout>[] = [];
    items
      .filter((item) => item.href !== path && !noPrefetch(item.href))
      .slice(0, 4)
      .forEach((item, i) => {
        timers.push(setTimeout(() => prefetchIntent(router, item.href), 1500 + i * 500));
      });
    return () => timers.forEach(clearTimeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [grouped, path]);
  const activeHref = pendingHref ?? current?.href;
  // Soft navigation: the shell (sidebar, top bar, bottom nav) stays mounted
  // and only the page segment swaps. Heavy / rarely used sections opt out of
  // prefetch so the menu does not flood a small server or a weak connection;
  // logout and center switch keep document navigation in the layout.
  const render = (item: Entry) => (
    <Link
      onMouseEnter={() => prefetchIntent(router, item.href)}
      onFocus={() => prefetchIntent(router, item.href)}
      onTouchStart={() => prefetchIntent(router, item.href)}
      onClick={() => { setPendingHref(item.href); onNavigate?.(); }}
      prefetch={noPrefetch(item.href) ? false : undefined}
      className={
        activeHref === item.href ? "workspace-link active" : "workspace-link"
      }
      aria-current={activeHref === item.href ? "page" : undefined}
      key={item.href}
      href={item.href}
    >
      {!grouped ? (
        <NavIcon name={item.title === "امروز" ? "home" : entryIcon(item.href)} />
      ) : !item.group ? (
        <><NavIcon name="home" /><span className="school-home-icon"><NavIcon name="dashboard" /></span></>
      ) : (
        <span className="workspace-nav-dot" aria-hidden />
      )}
      <span className="workspace-nav-title">{item.title}</span>
      <PendingMark />
    </Link>
  );
  if (!grouped) return <>{items.map(render)}</>;
  const groups = Array.from(
    new Set(items.map((item) => item.group).filter(Boolean)),
  );
  return (
    <>
      {items.filter((item) => !item.group).map(render)}
      {groups.map((group) => (
        <details
          key={group}
          className={
            "workspace-nav-group" +
            (activeGroup === group ? " current-group" : "")
          }
          open={expanded === group}
        >
          <summary
            onClick={(event) => {
              event.preventDefault();
              Expand(expanded === group ? undefined : group);
            }}
          >
            <NavIcon name={groupIcons[group!] || "education"} />
            <span>{group}</span>
            <svg
              className="workspace-group-chevron"
              width="15"
              height="15"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              aria-hidden
            >
              <path d="m8 10 4 4 4-4" />
            </svg>
          </summary>
          <div>{items.filter((item) => item.group === group).map(render)}</div>
        </details>
      ))}
    </>
  );
}
