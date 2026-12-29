import type { components } from "../identity/schema";

type Workspace = components["schemas"]["Workspace"];

/**
 * Single source of truth for menu/page consistency.
 *
 * Menu entries (entries.ts), page guards and the center guard all derive
 * from the rules below so a section is visible in the menu exactly when
 * its page is accessible.
 */

/** Sections that belong to the school (هنرستان آرزو) only; never in Mahour. */
export const schoolOnlyPaths = [
  "education",
  "instructors",
  "resources",
  "teaching",
  "enrollment",
  "attendance/daily",
  "calendar/sessions",
  "calendar/bells",
  "calendar/weekly",
  "calendar/publications",
  "calendar/changes",
] as const;

/** Sections that belong to the academy (آموزشگاه ماهور) only. */
export const academyOnlyPaths = ["academy"] as const;

export function isAcademy(center: string) {
  return center === "academy";
}

/**
 * If `pathname` is a section of the other center, returns which center it
 * belongs to ("school" | "academy"); otherwise null.
 */
export function foreignCenterSection(
  center: string,
  pathname: string,
): "school" | "academy" | null {
  const root = "/workspace/" + encodeURIComponent(center);
  if (pathname !== root && !pathname.startsWith(root + "/")) return null;
  const rest = pathname.slice(root.length + 1);
  const matches = (paths: readonly string[]) =>
    paths.some((path) => rest === path || rest.startsWith(path + "/"));
  if (isAcademy(center) && matches(schoolOnlyPaths)) return "school";
  if (!isAcademy(center) && matches(academyOnlyPaths)) return "academy";
  return null;
}

/**
 * Online class visibility, matching the page guard and the backend:
 * - hidden entirely until the main admin enables it, except the main admin
 *   (role "admin" + onlineclass.manage) who sees it to configure/enable;
 * - the backend additionally requires onlineclass.join for every API call,
 *   so without that grant the section must not appear at all.
 * Delegating onlineclass.manage to a non-admin therefore does not expose
 * the section (settings stay main-admin only, as designed).
 */
export function canManageOnlineClass(w: Workspace) {
  return w.role === "admin" && w.grants.includes("onlineclass.manage");
}

export function canSeeOnlineClass(w: Workspace) {
  return (
    w.grants.includes("onlineclass.join") &&
    (w.onlineClass || canManageOnlineClass(w))
  );
}
