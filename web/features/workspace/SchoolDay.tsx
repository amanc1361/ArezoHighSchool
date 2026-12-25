import Link from "next/link";
import { candidateData } from "../attempts/server";
import type { components } from "../identity/schema";
import { AttendanceOverview } from "./AttendanceOverview";

export async function SchoolDay({ center, deputy }: { center: string; deputy: boolean }) {
  const report = await candidateData<components["schemas"]["AttendanceDailyReport"]>(
    center, "/attendance/daily?page=1",
  ).catch(() => undefined);
  if (report === null) return null;
  if (!report) return <p role="alert">آمار امروز دریافت نشد. <Link href={"/workspace/" + encodeURIComponent(center) + "/attendance/daily"}>باز کردن گزارش روزانه</Link></p>;
  return <AttendanceOverview key={center + report.date} center={center} deputy={deputy}
    today={report.date} summary={report.summary} />;
}
