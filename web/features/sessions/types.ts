import type { components } from "../identity/schema";
type S = components["schemas"];
export type Draft = S["SessionDraft"];
export type Input = S["SessionDraftInput"];
export type Choice = S["SessionDraftChoice"];
export type Detail = S["SessionDraftDetail"];
export type Report = S["SessionDraftReport"];
export type Event = S["SessionDraftEvent"];
export type Page<T> = {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
};
export { date, clock } from "../calendar/types";
export function inputOf(value: Input): Input {
  return {
    yearId: value.yearId,
    offeringId: value.offeringId,
    spaceId: value.spaceId,
    date: value.date,
    startMinute: value.startMinute,
    endMinute: value.endMinute,
    lessonKind: value.lessonKind,
    instructorIds: value.instructorIds,
    note: value.note,
    enabled: value.enabled,
  };
}
