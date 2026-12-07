import type { components } from "../identity/schema";
type S = components["schemas"];
export type Profile = S["StudentEnrollment"];
export type Year = S["EnrollmentYear"];
export type Choice = S["EnrollmentChoice"];
export type Placement = S["EnrollmentPlacement"];
export type Transfer = S["EnrollmentTransfer"];
export type Selection = S["EnrollmentSelection"];
export type Event = S["EnrollmentEvent"];
export type Page<T> = {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
};
export function date(value: string) {
  return new Date(value + "T12:00:00Z").toLocaleDateString("fa-IR", {
    timeZone: "UTC",
  });
}
