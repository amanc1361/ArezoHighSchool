import type { components } from "../identity/schema";
export type Catalog = components["schemas"]["EducationCatalog"];
export type Year = components["schemas"]["EducationYear"];
export type Curriculum = components["schemas"]["EducationCurriculum"];
export type CopyPreview = components["schemas"]["EducationCopyPreview"];
export type Page<T> = {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
};
export const catalogKinds = {
  course: "درس‌ها",
  track: "رشته‌ها",
  grade: "پایه‌ها",
  topic: "مبحث‌ها",
} as const;
export type Kind = keyof typeof catalogKinds;
