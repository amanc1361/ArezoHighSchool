import type { components } from "../identity/schema";
type S = components["schemas"];
export type Authority = S["ReportAuthority"];
export type Context = S["ReportContext"];
export type Course = S["ReportCourse"];
export type Student = S["ReportStudent"];
export type Attendance = S["ReportAttendanceReport"];
export type Learning = S["ReportLearningReport"];
export type OverviewChoice = S["ReportOverviewChoice"];
export type LearningOverview = S["ReportLearningOverview"];
export type Overview = S["ReportOverview"];
export type OverviewQuery = S["ReportOverviewQuery"];
export type Export = S["ReportExport"];
export type Filters = Pick<
  S["ReportQuery"],
  | "startsOn"
  | "endsOn"
  | "offeringId"
  | "module"
  | "status"
  | "yearId"
  | "classId"
>;
export const attendanceStatuses: Record<string, string> = {
  present: "حاضر",
  absent: "غایب",
  late: "تأخیر",
  excused: "غیبت موجه",
  pending: "دفتر نهایی نشده",
  upcoming: "جلسهٔ آینده",
  cancelled: "لغوشده",
  not_held: "برگزار نشده",
};
export const learningStatuses: Record<string, string> = {
  not_submitted: "همهٔ تکالیف بدون تحویل",
  all_late: "همهٔ تحویل‌های دیرهنگام",
  all_submitted: "همهٔ فعالیت‌های تحویل‌شده",
  awaiting_result: "همهٔ فعالیت‌های بدون نتیجهٔ منتشرشده",
  missing: "در انتظار تحویل",
  overdue: "مهلت گذشته؛ تحویل نشده",
  submitted: "تحویل شده",
  late: "تحویل با تأخیر",
  scored: "نمره منتشر شده",
  exempt: "معاف",
  unreleased: "ارزشیابی بدون تحویل و نتیجه",
  cancelled: "لغوشده",
};
export function date(v: string) {
  return v
    ? new Date(v + "T12:00:00Z").toLocaleDateString("fa-IR", {
        timeZone: "UTC",
      })
    : "—";
}
export function datetime(v: string, zone: string) {
  return v
    ? new Date(v).toLocaleString("fa-IR", {
        timeZone: zone,
        dateStyle: "medium",
        timeStyle: "short",
      })
    : "—";
}
export function minute(v: number) {
  return `${Math.floor(v / 60)
    .toString()
    .padStart(2, "0")}:${(v % 60).toString().padStart(2, "0")}`;
}
export class RequestError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}
export async function read<T>(url: string, signal?: AbortSignal): Promise<T> {
  const r = await fetch(url, { cache: "no-store", signal });
  const v = await r.json();
  if (!r.ok)
    throw new RequestError(v.message || "دریافت گزارش ممکن نشد.", r.status);
  return v;
}
export function params(v: Filters, page = 1) {
  return new URLSearchParams({
    yearId: v.yearId,
    classId: v.classId,
    startsOn: v.startsOn,
    endsOn: v.endsOn,
    offeringId: v.offeringId,
    status: v.status,
    module: String(v.module),
    page: String(page),
  });
}
