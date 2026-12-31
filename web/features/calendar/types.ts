import type { components } from "../identity/schema";
export type Record = components["schemas"]["CalendarRecord"];
export type Input = components["schemas"]["CalendarInput"];
export type Choice = components["schemas"]["CalendarChoice"];
export type Event = components["schemas"]["CalendarEvent"];
export type Page<T> = {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
};
export const scopes = {
  center: "تمام مرکز",
  space: "فضای آموزشی",
  instructor: "دبیر",
} as const;
export const date = (v: string) =>
  new Date(v + "T12:00:00Z").toLocaleDateString("fa-IR", { timeZone: "UTC" });
/** Persian wall-clock time (Tehran) for an ISO timestamp, e.g. «۲۳:۰۰». */
export const timeOf = (iso: string) =>
  new Date(iso).toLocaleTimeString("fa-IR", {
    timeZone: "Asia/Tehran",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
export const clock = (minute: number) =>
  minute === 1440
    ? "24:00"
    : Math.floor(minute / 60)
        .toString()
        .padStart(2, "0") +
      ":" +
      (minute % 60).toString().padStart(2, "0");
export const duration = (v: { startMinute: number; endMinute: number }) =>
  v.startMinute === 0 && v.endMinute === 1440
    ? "تمام روز"
    : clock(v.startMinute) + " – " + clock(v.endMinute);
