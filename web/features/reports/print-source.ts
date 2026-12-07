import { params, type Filters, type OverviewQuery } from "./types";
import { overviewParams } from "./overview-filters";
export type PrintKind =
  "individual" | "attendance-overview" | "learning-overview";
export type PrintRequest =
  | {
      kind: "individual";
      student: string;
      family: boolean;
      section: "attendance" | "learning";
      query: Filters;
    }
  | { kind: "attendance-overview" | "learning-overview"; query: OverviewQuery };
export function printHref(center: string, request: PrintRequest) {
  const query =
    request.kind === "individual"
      ? params(request.query)
      : overviewParams(request.query);
  query.set("kind", request.kind);
  if (request.kind === "individual") {
    query.set("student", request.student);
    query.set("family", request.family ? "1" : "0");
    query.set("section", request.section);
  }
  return `/workspace/${encodeURIComponent(center)}/reports/print?` + query;
}
export function printEndpoint(center: string, request: PrintRequest) {
  const root = `/api/centers/${encodeURIComponent(center)}/reports`;
  if (request.kind !== "individual")
    return (
      root +
      (request.kind === "learning-overview"
        ? "/learning-overview/export?"
        : "/overview/export?") +
      overviewParams(request.query)
    );
  const query = params(request.query);
  query.set("section", request.section);
  return (
    root +
    `/${request.family ? "family" : "students"}/${encodeURIComponent(request.student)}/export?` +
    query
  );
}
export function printBack(center: string, request: PrintRequest) {
  const root = `/workspace/${encodeURIComponent(center)}`;
  if (request.kind !== "individual")
    return (
      root +
      "/reports/" +
      (request.kind === "learning-overview"
        ? "learning-overview"
        : "overview") +
      "?" +
      overviewParams(request.query)
    );
  return request.family
    ? root + `/family/${encodeURIComponent(request.student)}/reports`
    : root + "/reports";
}
export function parsePrintRequest(
  query: Record<string, string | string[] | undefined>,
): PrintRequest | null {
  const s = (key: string) =>
    typeof query[key] === "string" ? (query[key] as string) : "";
  const n = (key: string) => {
    const v = s(key);
    return v === ""
      ? 0
      : /^\d+$/.test(v) && Number.isSafeInteger(Number(v))
        ? Number(v)
        : -1;
  };
  const fields = {
    startsOn: s("startsOn"),
    endsOn: s("endsOn"),
    yearId: s("yearId"),
    classId: s("classId"),
    offeringId: s("offeringId"),
    module: n("module"),
  };
  const kind = s("kind");
  if (kind === "individual") {
    const section = s("section");
    if (!s("student") || !["attendance", "learning"].includes(section))
      return null;
    return {
      kind,
      student: s("student"),
      family: s("family") === "1",
      section: section as "attendance" | "learning",
      query: { ...fields, status: s("status") },
    };
  }
  if (kind === "attendance-overview" || kind === "learning-overview")
    return {
      kind,
      query: {
        ...fields,
        q: s("q"),
        focus: s("focus"),
        order: s("order"),
        page: 1,
      },
    };
  return null;
}
