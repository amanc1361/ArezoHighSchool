import type { OverviewQuery } from "./types";
export const emptyOverview: OverviewQuery = {
  module: 0,
  startsOn: "",
  endsOn: "",
  yearId: "",
  classId: "",
  offeringId: "",
  q: "",
  focus: "",
  order: "absent",
  page: 1,
};
export function overviewParams(q: OverviewQuery, options = false) {
  const p = new URLSearchParams({
    module: String(q.module),
    startsOn: q.startsOn,
    endsOn: q.endsOn,
    yearId: q.yearId,
    classId: q.classId,
    offeringId: q.offeringId,
  });
  if (!options) {
    p.set("q", q.q);
    p.set("focus", q.focus);
    p.set("order", q.order);
    p.set("page", String(q.page));
  }
  return p;
}
export function safeDate(value: string | undefined, fallback: string) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return fallback;
  const d = new Date(value + "T12:00:00Z");
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === value
    ? value
    : fallback;
}
