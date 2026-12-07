import type { components } from "../identity/schema";
export type Detail = components["schemas"]["ChangeDetail"];
export type Input = components["schemas"]["ChangeInput"];
export type Command = components["schemas"]["ChangeCommand"];
export type Change = components["schemas"]["SessionChange"];
export type Report = components["schemas"]["SessionDraftReport"];
export const actionTitles = {
  cancel: "لغو تک‌جلسه",
  reschedule: "جایگزینی جلسه",
  makeup: "جلسهٔ جبرانی",
};
export { date, clock } from "../weekly/types";
