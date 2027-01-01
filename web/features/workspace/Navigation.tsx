"use client";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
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
export function Navigation({
  items,
  grouped = true,
  onNavigate,
}: {
  items: Entry[];
  grouped?: boolean;
  onNavigate?: () => void;
}) {
  const path = navigationPath(usePathname()),
    current = items
      .filter((item) => path === item.href || (item.group !== undefined && path.startsWith(item.href + "/")))
      .sort((a, b) => b.href.length - a.href.length)[0],
    activeGroup = current?.group,
    [expanded, Expand] = useState<string | undefined>(activeGroup);
  useEffect(() => Expand(activeGroup), [path, activeGroup]);
  // Use document navigation for section links so they work independently of the client router.
  const render = (item: Entry) => (
    <a
      onClick={onNavigate}
      className={
        current?.href === item.href ? "workspace-link active" : "workspace-link"
      }
      aria-current={current?.href === item.href ? "page" : undefined}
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
    </a>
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
