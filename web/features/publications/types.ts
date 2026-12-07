import type { components } from "../identity/schema";
export type Publication = components["schemas"]["Publication"];
export type Preparation = components["schemas"]["PublicationPreparation"];
export type PublishedSession = components["schemas"]["PublishedSession"];
export type PublicationDetail = components["schemas"]["PublicationDetail"];
export type Context = components["schemas"]["PublicationContext"];
export type Page<T> = {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
};
export { date, clock } from "../weekly/types";
