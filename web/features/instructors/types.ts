import type { components } from "../identity/schema";
export type Instructor = components["schemas"]["Instructor"];
export type InstructorInput = components["schemas"]["InstructorInput"];
export type InstructorPage = components["schemas"]["InstructorPage"];
export type WeeklyRange = components["schemas"]["InstructorWeeklyRange"];
export type TimeRange = components["schemas"]["InstructorTimeRange"];
export type Exception = components["schemas"]["InstructorException"];
export type AvailabilityYear = components["schemas"]["InstructorAvailabilityYear"];
export type AvailabilitySubmission = components["schemas"]["InstructorAvailabilitySubmission"];
export const days = [
  "شنبه",
  "یکشنبه",
  "دوشنبه",
  "سه‌شنبه",
  "چهارشنبه",
  "پنجشنبه",
  "جمعه",
];
export function clock(n: number) {
  return (
    String(Math.floor(n / 60)).padStart(2, "0") +
    ":" +
    String(n % 60).padStart(2, "0")
  );
}
export function minutes(v: string) {
  const [h, m] = v.split(":").map(Number);
  return h * 60 + m;
}
export function hours(n: number, unit: number) {
  return (n / unit).toLocaleString("fa", { maximumFractionDigits: 2 });
}
export function rangesIssue(ranges: TimeRange[]) {
  const sorted = [...ranges].sort((a, b) => a.start - b.start);
  return sorted.some(
    (r, i) => r.start < 0 || r.end > 1440 || r.end <= r.start ||
      (i > 0 && sorted[i - 1].end > r.start),
  );
}

export function sameWeeklyRanges(left: WeeklyRange[], right: WeeklyRange[]) {
  const keys = (ranges: WeeklyRange[]) => ranges.map(({ day, start, end }) => [day, start, end].join(":")).sort().join(",");
  return keys(left) === keys(right);
}
