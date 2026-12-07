import type { components } from "../identity/schema";
export type Instructor = components["schemas"]["Instructor"];
export type InstructorInput = components["schemas"]["InstructorInput"];
export type InstructorPage = components["schemas"]["InstructorPage"];
export type WeeklyRange = components["schemas"]["InstructorWeeklyRange"];
export type TimeRange = components["schemas"]["InstructorTimeRange"];
export type Exception = components["schemas"]["InstructorException"];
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
