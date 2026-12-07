import { normalizeDigits as digits } from "./locale";
const calendar = new Intl.DateTimeFormat("en-u-ca-persian", {
  timeZone: "UTC",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
function parts(date: Date) {
  const items = calendar.formatToParts(date);
  return ["year", "month", "day"].map((type) =>
    Number(items.find((item) => item.type === type)?.value),
  );
}
export function gregorian(input: string): string | null {
  const match = digits(input).match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/);
  if (!match) return null;
  const [year, month, day] = match.slice(1).map(Number);
  if (
    year < 1300 ||
    year > 1600 ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31
  )
    return null;
  // Intl is the single calendar conversion source. Search a bounded Gregorian year.
  const start = Date.UTC(year + 621, 2, 1);
  for (let offset = 0; offset < 390; offset++) {
    const date = new Date(start + offset * 86400000),
      p = parts(date);
    if (p[0] === year && p[1] === month && p[2] === day)
      return date.toISOString().slice(0, 10);
  }
  return null;
}
export function persian(date: string) {
  if (!date) return "";
  const [year, month, day] = parts(new Date(date.slice(0, 10) + "T12:00:00Z"));
  return [
    year,
    String(month).padStart(2, "0"),
    String(day).padStart(2, "0"),
  ].join("/");
}

export const persianMonths = [
  "فروردین",
  "اردیبهشت",
  "خرداد",
  "تیر",
  "مرداد",
  "شهریور",
  "مهر",
  "آبان",
  "آذر",
  "دی",
  "بهمن",
  "اسفند",
];
export function todayGregorian() {
  const p = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Tehran",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  return ["year", "month", "day"]
    .map((key) => p.find((item) => item.type === key)?.value)
    .join("-");
}
export function addDays(date: string, days: number) {
  const value = new Date(date + "T12:00:00Z");
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}
export function monthGrid(year: number, month: number) {
  const first = gregorian(`${year}/${month}/01`);
  if (!first) return [];
  const offset = (new Date(first + "T12:00:00Z").getUTCDay() + 1) % 7;
  return Array.from({ length: 42 }, (_, i) => {
    const date = addDays(first, i - offset),
      [y, m, d] = persian(date).split("/").map(Number);
    return {
      date,
      year: y,
      month: m,
      day: d,
      inMonth: y === year && m === month,
    };
  });
}
