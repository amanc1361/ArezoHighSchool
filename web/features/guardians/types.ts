import type { components } from "../identity/schema";
type S = components["schemas"];
export type Link = S["GuardianLink"];
export type Input = S["GuardianInput"];
export type Choice = S["GuardianChoice"];
export type Settings = S["GuardianSettings"];
export type Event = S["GuardianEvent"];
export type Child = S["FamilyChild"];
export type Annual = S["FamilyAnnual"];
export type FamilyRecord = S["FamilyRecord"];
export type Scopes = S["GuardianScopes"];
export type Page<T> = {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
};
export { date } from "../enrollment/types";
export const statuses: Record<string, string> = {
  active: "دسترسی فعال",
  scheduled: "شروع در آینده",
  expired: "پایان‌یافته",
  inactive: "غیرفعال",
  "member-inactive": "حساب غیرفعال",
};
