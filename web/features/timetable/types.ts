import type { components } from "../identity/schema";
export type BellInput = components["schemas"]["BellInput"];
export type BellRecord = components["schemas"]["BellRecord"];
export type BellSlot = components["schemas"]["BellSlot"];
export type BellShift = components["schemas"]["BellShift"];
export type BellChoice = components["schemas"]["BellChoice"];
export type BellEvent = components["schemas"]["BellEvent"];
export type Page<T> = {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
};
export const weekdays = [
  { id: 6, title: "شنبه" },
  { id: 0, title: "یکشنبه" },
  { id: 1, title: "دوشنبه" },
  { id: 2, title: "سه‌شنبه" },
  { id: 3, title: "چهارشنبه" },
  { id: 4, title: "پنجشنبه" },
  { id: 5, title: "جمعه" },
];
export function inputOf(v: BellInput): BellInput {
  return {
    yearId: v.yearId,
    periodId: v.periodId,
    title: v.title,
    startsOn: v.startsOn,
    endsOn: v.endsOn,
    active: v.active,
    shifts: v.shifts,
    slots: v.slots,
  };
}
export { clock, date, timeOf } from "../calendar/types";
