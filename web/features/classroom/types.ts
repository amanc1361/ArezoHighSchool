import type { components } from "../identity/schema";
type S = components["schemas"];
export type Course = S["LearningCourse"];
export type Activity = S["LearningActivity"];
export type Input = S["LearningInput"];
export type Detail = S["LearningDetail"];
export type Work = S["LearningWork"];
export type File = S["LearningFile"];
export type Command = S["LearningCommand"];
export type SubmitCommand = S["LearningSubmitCommand"];
export type ReviewCommand = S["LearningReviewCommand"];
export type Review = S["LearningReview"];
export type Result = S["LearningResult"];
export type Lesson = S["LearningLesson"];
export type BoardRow = S["LearningBoardRow"];
export type Page<T> = {
  items: T[];
  page: number;
  total: number;
  pageSize: number;
};
export const root = (center: string) =>
  `/api/centers/${encodeURIComponent(center)}/classroom`;
export const base = (center: string) =>
  `/workspace/${encodeURIComponent(center)}/classroom`;
export const score = (n: number) =>
  (n / 100).toLocaleString("fa-IR", { maximumFractionDigits: 2 });
export const stateTitle = (state: string) =>
  ({
    draft: "پیش‌نویس",
    published: "منتشرشده",
    cancelled: "لغوشده",
    deleted: "بایگانی‌شده",
  })[state] || state;
export { date, clock, timeOf } from "../weekly/types";
export async function read<T>(url: string, signal?: AbortSignal): Promise<T> {
  const r = await fetch(url, { cache: "no-store", signal });
  const v = await r.json();
  if (!r.ok) throw Error(v.message || "دریافت اطلاعات درس ممکن نشد.");
  return v;
}
export function number(text: string) {
  return Number(
    text
      .replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 1776))
      .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 1632))
      .replace("٫", "."),
  );
}
