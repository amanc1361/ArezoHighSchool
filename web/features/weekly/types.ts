import type { components } from "../identity/schema";
export type ViewMode = "class" | "school" | "full";
export type Entry = components["schemas"]["WeeklyEntry"];
export type Input = components["schemas"]["WeeklyInput"];
export type Record = components["schemas"]["WeeklyRecord"];
export type Choice = components["schemas"]["WeeklyChoice"];
export type Detail = components["schemas"]["WeeklyDetail"];
export type Report = components["schemas"]["WeeklyReport"];
export type Event = components["schemas"]["WeeklyEvent"];
export type Pattern = components["schemas"]["BellRecord"];
export type Slot = components["schemas"]["BellSlot"];
export type Page<T> = {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
};
export { weekdays, clock, date, timeOf } from "../timetable/types";
export function inputOf(v: Input): Input {
  return {
    yearId: v.yearId,
    patternId: v.patternId,
    title: v.title,
    classIds: v.classIds,
    entries: v.entries,
    goals: v.goals,
    active: v.active,
  };
}
export function slotWindow(entry: Entry, pattern: Pattern) {
  const items = pattern.slots
    .filter((s) => entry.slotIds.includes(s.id))
    .sort((a, b) => a.startMinute - b.startMinute);
  return {
    day: items[0]?.weekday ?? -1,
    shift: items[0]?.shiftId || "",
    start: items[0]?.startMinute ?? 0,
    end: items.at(-1)?.endMinute ?? 0,
    minutes: items.reduce((n, s) => n + s.endMinute - s.startMinute, 0),
  };
}
