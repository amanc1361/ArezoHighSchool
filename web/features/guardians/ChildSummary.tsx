"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { components } from "../identity/schema";
import { Chart } from "../charts/Chart";
import { addDays } from "../../lib/persian-date";
import { read, date, datetime, type Authority, type Attendance, type Learning } from "../reports/types";
import styles from "./child-summary.module.css";
type Child = components["schemas"]["FamilyChild"];
export function ChildSummary({ center, child }: { center: string; child: Child }) {
  const [data, setData] = useState<{ startsOn: string; endsOn: string; absence?: Attendance; overdue?: Learning; scores?: Learning } | null>(null);
  const [error, fail] = useState("");
  const [days, setDays] = useState(30);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    if (!child.scopes.attendance && !child.scopes.learning) return;
    const abort = new AbortController();
    setData(null); fail("");
    const api = `/api/centers/${encodeURIComponent(center)}/reports/family/${encodeURIComponent(child.student)}`;
    void (async () => {
      try {
        const authority = await read<Authority>(api, abort.signal);
        const startsOn = addDays(authority.today, 1 - days), endsOn = authority.today;
        const params = new URLSearchParams({ startsOn, endsOn });
        const [absence, overdue, scores] = await Promise.all([
          authority.attendance ? read<Attendance>(api + "/attendance?" + params + "&status=absent", abort.signal) : undefined,
          authority.learning ? read<Learning>(api + "/learning?" + params + "&status=overdue", abort.signal) : undefined,
          authority.learning ? read<Learning>(api + "/learning?" + params + "&status=scored", abort.signal) : undefined,
        ]);
        if (!abort.signal.aborted) setData({ startsOn, endsOn, absence, overdue, scores });
      } catch (e) { if (!abort.signal.aborted) fail(e instanceof Error ? e.message : "خلاصهٔ آموزشی دریافت نشد."); }
    })();
    return () => abort.abort();
  }, [center, child.student, child.scopes.attendance, child.scopes.learning, days, attempt]);
  if (!child.scopes.attendance && !child.scopes.learning) return null;
  if (error) return <p role="alert">{error} <button type="button" onClick={() => retry((n) => n + 1)}>دریافت دوبارهٔ خلاصه</button></p>;
  if (!data) return <p role="status">در حال دریافت خلاصهٔ آموزشی…</p>;
  const href = (section: string, status: string, record = "") => `/workspace/${encodeURIComponent(center)}/family/${encodeURIComponent(child.student)}/reports?` + new URLSearchParams({ section, status, record, startsOn: data.startsOn, endsOn: data.endsOn });
  const scores = (data.scores?.rows.items ?? [])
    .filter((r) => r.score !== null && r.maxScore > 0 && r.releasedAt)
    .sort((a, b) => b.releasedAt.localeCompare(a.releasedAt)).slice(0, 6).reverse();
  return <section className={styles.summary} aria-label={"خلاصهٔ آموزشی " + child.name}>
    <h3>پیگیری {days.toLocaleString("fa")} روز اخیر</h3>
    <label>بازهٔ گزارش <select value={days} onChange={(e) => setDays(Number(e.target.value))}>
      {[7, 30, 90].map((n) => <option key={n} value={n}>{n.toLocaleString("fa")} روز اخیر</option>)}
    </select></label>
    <p>فعالیت‌ها بر اساس تاریخ آغازشان در این بازه‌اند.</p>
    <ul>
      {data.absence && <li><Link href={href("attendance", "absent")}>غیبت ثبت‌شده <strong>{data.absence.rows.total.toLocaleString("fa")}</strong></Link></li>}
      {data.overdue && <li><Link href={href("learning", "overdue")}>تکلیف بدون تحویل با مهلت گذشته <strong>{data.overdue.rows.total.toLocaleString("fa")}</strong></Link></li>}
      {data.scores && <li><Link href={href("learning", "scored")}>نتیجهٔ منتشرشده <strong>{data.scores.rows.total.toLocaleString("fa")}</strong></Link></li>}
    </ul>
    {scores.length > 0 && <Chart title="نمره‌های منتشرشده" description="تا شش نتیجه از فهرست این بازه، به ترتیب انتشار. هر ستون درصد نمره از بارم همان فعالیت است." kind="bar" points={scores.map((r) => ({
      id: r.id, label: r.courseTitle + " · " + r.title, count: 1, value: 100 * r.score! / r.maxScore,
    }))} />}
    {data.absence?.rows.items.slice(0, 2).map((r) => <Link className={styles.event} key={r.id} href={href("attendance", "absent", r.id)}>غیبت · {r.courseTitle}<small>{date(r.date)}</small></Link>)}
    {data.overdue?.rows.items.slice(0, 2).map((r) => <Link className={styles.event} key={r.id} href={href("learning", "overdue", r.id)}>بدون تحویل · {r.title}<small>{r.courseTitle} · {datetime(r.dueAt, r.timezone)}</small></Link>)}
    {data.scores?.rows.items.slice(0, 2).map((r) => <Link className={styles.event} key={r.id} href={href("learning", "scored", r.id)}>نتیجه · {r.title}<small>{r.score === null ? "بدون نمره" : `${(r.score / 100).toLocaleString("fa")} از ${(r.maxScore / 100).toLocaleString("fa")}`} · {r.courseTitle}</small></Link>)}
  </section>;
}
