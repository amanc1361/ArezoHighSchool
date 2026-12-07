import type { components } from "../identity/schema";
export type Definition = components["schemas"]["ResourceDefinition"];
export type Space = components["schemas"]["SpaceRecord"];
export type StockItem = components["schemas"]["StockItem"];
export type ClassRecord = components["schemas"]["ClassRecord"];
export type Offering = components["schemas"]["Offering"];
export type Option = components["schemas"]["PlanningOption"];
export type SpaceNeed = components["schemas"]["SpaceNeed"];
export type SpaceCheck = components["schemas"]["SpaceCheck"];
export type Page<T> = {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
};
