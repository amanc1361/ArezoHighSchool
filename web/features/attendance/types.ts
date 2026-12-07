import type { components } from "../identity/schema";
export type Session = components["schemas"]["AttendanceSession"];
export type SessionPage = components["schemas"]["AttendanceSessionPage"];
export type Detail = components["schemas"]["AttendanceDetail"];
export type Student = components["schemas"]["AttendanceStudent"];
export type Mark = components["schemas"]["AttendanceMark"];
export type Command = components["schemas"]["AttendanceCommand"];
export type Context = components["schemas"]["AttendanceContext"];
export const statuses: { value: Mark["status"]; title: string }[] = [
  { value: "unmarked", title: "ثبت‌نشده" },
  { value: "present", title: "حاضر" },
  { value: "absent", title: "غایب" },
  { value: "late", title: "با تأخیر" },
  { value: "excused", title: "غیبت موجه" },
];
export const statusTitle = (value: string) =>
  statuses.find((s) => s.value === value)?.title || value;
export const outcomeTitle = (s: Session) =>
  s.state === "cancelled"
    ? "جلسه لغوشده"
    : s.registerState !== "finalized"
      ? "دفتر باز"
      : s.outcome === "not_held"
        ? "برگزار نشده"
        : "نهایی شده";
export { date, clock } from "../weekly/types";
export function api(center: string) {
  return "/api/centers/" + encodeURIComponent(center) + "/attendance";
}
export async function read<T>(url: string, signal?: AbortSignal): Promise<T> {
  const r = await fetch(url, { cache: "no-store", signal });
  const d = await r.json();
  if (!r.ok) throw Error(d.message || "دریافت دفتر جلسه ممکن نشد.");
  return d;
}
