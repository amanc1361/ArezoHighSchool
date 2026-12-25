import Link from "next/link";
import { candidateData } from "../attempts/server";
import type { components } from "../identity/schema";
import { date } from "../weekly/types";
import styles from "./today.module.css";

const indicators = [
  ["pending", "دفتر نهایی‌نشده یا ثبت ناقص"],
  ["absent", "غیبت در یک یا چند جلسه"],
  ["late", "تأخیر ثبت‌شده"],
  ["present", "حضور ثبت‌شده"],
] as const;

export async function SchoolDay({ center, deputy }: { center: string; deputy: boolean }) {
  const root = "/workspace/" + encodeURIComponent(center) + "/attendance/daily";
  const report = await candidateData<components["schemas"]["AttendanceDailyReport"]>(
    center, "/attendance/daily?page=1",
  ).catch(() => undefined);
  if (report === null) return null;
  if (!report) return <p role="alert">آمار امروز دریافت نشد. <Link href={root}>باز کردن گزارش روزانه</Link></p>;
  return <section className={styles.today} aria-label="حضور روزانهٔ مدرسه">
    <h2>{deputy ? "پیگیری حضور امروز" : "وضعیت امروز مدرسه"} · {date(report.date)}</h2>
    <Link href={root + "?date=" + report.date}>{report.rows.total.toLocaleString("fa")} هنرجو در گزارش روزانه</Link>
    <div className={styles.indicators}>
      {indicators.map(([status, title]) => (
        <Link key={status} href={root + "?" + new URLSearchParams({ date: report.date, status })}>
          <strong>{(report.summary[status] ?? 0).toLocaleString("fa")}</strong>
          <span>{title}</span>
        </Link>
      ))}
    </div>
  </section>;
}
