import type { components } from "../../identity/schema";
import { read, root, type Activity, type Detail, type Lesson, type Page } from "../types";
import { api, type Detail as AttendanceDetail, type Student } from "../../attendance/types";

export type Mode = "attendance" | "grades";
export type Learner = components["schemas"]["LearningLearner"];
export type GradeMark = components["schemas"]["LearningReviewMark"];
export type Batch = components["schemas"]["LearningBatchReviewCommand"];
export type Column = {
  id: string;
  date: string;
  title: string;
  activity?: Activity;
  attendance?: AttendanceDetail["session"];
  people: (Student | Learner)[];
};
export type Edit = { column: string; account: number; status: string; value: string; note: string };
export const key = (column: string, account: number) => column + ":" + account;

// Fetch every audience page; never silently treat the first page as the class.
async function audience<T>(first: Page<T>, next: (p: number) => Promise<Page<T>>) {
  const items = [...first.items];
  for (let p = 2; items.length < first.total; p++) {
    const page = await next(p);
    if (!page.items.length) throw Error("فهرست هنرجویان تغییر کرده است؛ دفتر را دوباره دریافت کنید.");
    items.push(...page.items);
    if (items.length > 2000) throw Error("این فهرست بیش از ظرفیت دفتر است؛ از دفتر جلسه یا فعالیت استفاده کنید.");
  }
  return items;
}
export async function registerColumns(center: string, course: string, mode: Mode, page: number, offset: number, signal: AbortSignal, focusId?: string) {
  const url = root(center) + "/courses/" + course;
  const meta = await read<Page<Lesson | Activity>>(url + (mode === "attendance" ? "/sessions" : "/activities") + "?page=" + page, signal);
  const candidates = meta.items.filter((item) => mode === "attendance" ? (item as Lesson).canAttend : ["published", "cancelled"].includes((item as Activity).state));
  const selected = candidates.slice(offset, offset + 5);
  if (mode === "grades" && focusId && page === 1 && offset === 0 && !selected.some((c) => c.id === focusId)) {
    selected.splice(0, selected.length === 5 ? 1 : 0, { id: focusId } as Activity);
  }
  const columns = await Promise.all(selected.map(async (item): Promise<Column> => {
    if (mode === "attendance") {
      const lesson = item as Lesson;
      const path = api(center) + "/" + item.id;
      const first = await read<AttendanceDetail>(path, signal);
      const people = await audience(first.students, async (p) => (await read<AttendanceDetail>(path + "?page=" + p, signal)).students);
      return { id: item.id, date: lesson.date, title: first.session.title, attendance: first.session, people };
    }
    const path = root(center) + "/activities/" + item.id;
    const first = await read<Detail>(path, signal);
    if (first.course.id !== course) throw Error("فعالیت متعلق به این درس نیست.");
    const people = await audience(first.learners, async (p) => (await read<Detail>(path + "?page=" + p, signal)).learners);
    return { id: item.id, date: first.activity.dueAt.slice(0, 10), title: first.activity.title, activity: first.activity, people };
  }));
  columns.sort((a, b) => a.date.localeCompare(b.date) || (a.attendance?.startMinute ?? 0) - (b.attendance?.startMinute ?? 0));
  return { columns, total: meta.total, size: meta.pageSize, available: candidates.length };
}

export function original(column: Column, account: number): Edit | null {
  const person = column.people.find((p) => p.accountId === account);
  if (!person) return null;
  if ("status" in person) return { column: column.id, account, status: person.status, value: String(person.lateMinutes), note: person.note };
  const review = person.review?.submissionVersion === person.submissionVersion ? person.review : null;
  return { column: column.id, account, status: review?.status ?? "scored", value: review ? String(review.score / 100) : "", note: review?.feedback ?? "" };
}
export const sameEdit = (a: Edit, b: Edit) => a.status === b.status && a.value === b.value && a.note === b.note;
