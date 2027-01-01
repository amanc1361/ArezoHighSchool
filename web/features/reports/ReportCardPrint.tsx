"use client";
import "../printing/printing.css";
import { useEffect, useState } from "react";
import Link from "next/link";
import { PrintBrandLogo, PrintCenterTitle, PrintWatermark } from "../printing/PrintBrand";
import { PrintButton } from "../printing/PrintButton";
import { read, date, type Export } from "./types";
import "./report-card.css";

export type CardPeriod = "weekly" | "monthly" | "yearly";
const titles: Record<CardPeriod, string> = { weekly: "کارنامهٔ هفتگی", monthly: "کارنامهٔ ماهانه", yearly: "کارنامهٔ سالانه" };
const days: Record<CardPeriod, number> = { weekly: 7, monthly: 30, yearly: 365 };
const fa = (n: number) => n.toLocaleString("fa", { maximumFractionDigits: 2 });
const status = (avg: number) => avg >= 17 ? ["عالی", "excellent"] : avg >= 14 ? ["خوب", "good"] : avg >= 10 ? ["قابل قبول", "ok"] : ["نیازمند تلاش", "weak"];

export function ReportCardPrint({ center, centerTitle, student, family, period }: { center: string; centerTitle: string; student: string; family: boolean; period: CardPeriod }) {
  const [data, setData] = useState<Export | null>(null);
  const [prevAvg, setPrevAvg] = useState<number | null>(null);
  const [error, setError] = useState("");
  const end = new Date(); const start = new Date(end); start.setDate(start.getDate() - days[period] + 1);
  const prevEnd = new Date(start); prevEnd.setDate(prevEnd.getDate() - 1);
  const prevStart = new Date(prevEnd); prevStart.setDate(prevStart.getDate() - days[period] + 1);
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const range = { startsOn: iso(start), endsOn: iso(end) };
  useEffect(() => {
    const root = `/api/centers/${encodeURIComponent(center)}/reports/${family ? "family" : "students"}/${encodeURIComponent(student)}/export?`;
    const q = (r: { startsOn: string; endsOn: string }) => new URLSearchParams({ yearId: "", classId: "", offeringId: "", status: "", module: "0", page: "1", ...r });
    Promise.all([
      read<Export>(root + q(range) + "&section=learning").catch(() => null),
      read<Export>(root + q(range) + "&section=attendance").catch(() => null),
      read<Export>(root + q({ startsOn: iso(prevStart), endsOn: iso(prevEnd) }) + "&section=learning").catch(() => null),
    ]).then(([l, a, p]) => {
      if (!l?.learning && !a?.attendance) { setError("دادهٔ کارنامه در دسترس نیست یا اجازهٔ مشاهدهٔ آن را ندارید."); return; }
      setData({ learning: l?.learning ?? null, attendance: a?.attendance ?? null });
      const pr = (p?.learning?.rows.items ?? []).filter((r) => r.score !== null && r.maxScore > 0);
      setPrevAvg(pr.length ? pr.reduce((s, r) => s + (r.score! / r.maxScore) * 20, 0) / pr.length : null);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [center, student, family, period]);

  const learning = data?.learning, attendance = data?.attendance;
  const rows = learning?.rows.items ?? [];
  const scored = rows.filter((r) => r.score !== null && r.maxScore > 0);
  const avg = scored.length ? scored.reduce((s, r) => s + (r.score! / r.maxScore) * 20, 0) / scored.length : null;
  const trend = avg !== null && prevAvg !== null ? avg - prevAvg : null;
  const standings = new Map((learning?.standings ?? []).map((s) => [s.offeringId, s]));
  const byCourse = new Map<string, { title: string; sum: number; n: number }>();
  for (const r of scored) { const c = byCourse.get(r.offeringId) ?? { title: r.courseTitle, sum: 0, n: 0 }; c.sum += (r.score! / r.maxScore) * 20; c.n++; byCourse.set(r.offeringId, c); }
  const courses = [...byCourse.entries()].map(([offeringId, c]) => {
    const s = standings.get(offeringId);
    return { offeringId, title: c.title, avg: s?.average ?? c.sum / c.n, n: s?.scored ?? c.n, classAvg: s?.classAverage ?? null, rank: s?.rank ?? null, classSize: s?.classSize ?? null };
  }).sort((a, b) => b.avg - a.avg);
  const ranks = courses.filter((c) => c.rank !== null);
  const meanRank = ranks.length ? ranks.reduce((s, c) => s + c.rank!, 0) / ranks.length : null;
  const classTitles = [...new Set(rows.map((r) => r.classTitle).filter(Boolean))];
  const name = learning?.authority.name || attendance?.authority.name || student;
  const presence = attendance?.summary.presencePercent;
  const dist = { excellent: 0, good: 0, ok: 0, weak: 0 } as Record<string, number>;
  courses.forEach((c) => { dist[status(c.avg)[1]]++; });
  const spark = [...scored].sort((a, b) => (a.releasedAt || a.dueAt).localeCompare(b.releasedAt || b.dueAt)).slice(-14)
    .map((r) => (r.score! / r.maxScore) * 20);
  const points = spark.map((v, i) => `${spark.length > 1 ? (i / (spark.length - 1)) * 100 : 50},${34 - (v / 20) * 30}`).join(" ");
  const submitted = learning ? Math.max(learning.summary.submitted, learning.summary.scored) : null;
  const totalTasks = learning?.summary.total ?? null;

  return (
    <div className="report-card-print">
      <style media="print">{`@page { size: A4 portrait; margin: 10mm; }`}</style>
      <div className="print-toolbar" data-no-print>
        <div><Link href={`/workspace/${encodeURIComponent(center)}/reports`}>بازگشت به گزارش‌ها</Link><p>{titles[period]} بر اساس نمره‌های منتشرشده و حضور ثبت‌شده در بازهٔ انتخابی محاسبه می‌شود.</p></div>
        <PrintButton label="چاپ کارنامه / ذخیرهٔ PDF" disabled={!data} />
      </div>
      {error && <p role="alert">{error}</p>}
      {!data && !error && <p>در حال آماده‌سازی کارنامه…</p>}
      {data && (
        <article className="report-card rc-minimal print-doc" data-print-document>
          <PrintWatermark />
          <header className="rc-head">
            <PrintBrandLogo />
            <div>
              <p className="rc-center"><PrintCenterTitle fallback={centerTitle} /></p>
              <h1>{titles[period]} <span>· {name}</span></h1>
              <p className="rc-meta">{classTitles.length > 0 && <>کلاس {classTitles.join("، ")} · </>}{date(range.startsOn)} تا {date(range.endsOn)}</p>
            </div>
            {avg !== null && <div className="rc-verdict"><strong>{fa(avg)}</strong><span>از ۲۰ · {status(avg)[0]}</span></div>}
          </header>

          <div className="rc-kpis">
            <div><span>روند نسبت به دورهٔ قبل</span><strong className={trend === null ? "" : trend >= 0 ? "up" : "down"}>{trend === null ? "—" : `${trend >= 0 ? "▲" : "▼"} ${fa(Math.abs(trend))}`}</strong></div>
            <div><span>میانگین رتبه در درس‌ها</span><strong>{meanRank === null ? "—" : fa(meanRank)}</strong></div>
            <div><span>حضور قطعی</span><strong>{presence == null ? "—" : fa(presence / 100) + "٪"}</strong><small>غیبت {fa(attendance?.summary.absent ?? 0)} · تأخیر {fa(attendance?.summary.late ?? 0)}</small></div>
            <div><span>تحویل تکلیف</span><strong>{submitted === null || !totalTasks ? "—" : `${fa(submitted)} از ${fa(totalTasks)}`}</strong><small>نمرهٔ منتشرشده {fa(learning?.summary.scored ?? 0)}</small></div>
          </div>

          {courses.length > 0 && (
            <div className="rc-insights">
              <p>قوی‌ترین: <b>{courses[0].title} ({fa(courses[0].avg)})</b></p>
              <p>نیازمند توجه: <b>{courses[courses.length - 1].title} ({fa(courses[courses.length - 1].avg)})</b></p>
              <p className="rc-dist">
                {dist.excellent > 0 && <i className="pill excellent">عالی {fa(dist.excellent)}</i>}
                {dist.good > 0 && <i className="pill good">خوب {fa(dist.good)}</i>}
                {dist.ok > 0 && <i className="pill ok">قابل قبول {fa(dist.ok)}</i>}
                {dist.weak > 0 && <i className="pill weak">نیازمند تلاش {fa(dist.weak)}</i>}
              </p>
              {spark.length > 1 && (
                <svg className="rc-spark" viewBox="0 0 100 36" preserveAspectRatio="none" aria-label="روند نمره‌ها">
                  <polyline points={points} fill="none" stroke="#90278e" strokeWidth="2" />
                </svg>
              )}
            </div>
          )}

          <table className="rc-table rc-min-table">
            <thead><tr><th>درس</th><th>میانگین هنرجو</th><th>میانگین کلاس</th><th>اختلاف</th><th>رتبه در کلاس</th><th>وضعیت</th></tr></thead>
            <tbody>
              {courses.map((c) => {
                const [label, cls] = status(c.avg);
                const delta = c.classAvg === null ? null : c.avg - c.classAvg;
                return (
                  <tr key={c.offeringId}>
                    <td><b>{c.title}</b><small>{fa(c.n)} نمره</small></td>
                    <td><span className="rc-avg">{fa(c.avg)}</span><span className="rc-mini-bar"><i style={{ inlineSize: `${Math.min(100, (c.avg / 20) * 100)}%` }} /></span></td>
                    <td>{c.classAvg === null ? "—" : fa(c.classAvg)}</td>
                    <td className={delta === null ? "" : delta >= 0 ? "up" : "down"}>{delta === null ? "—" : `${delta >= 0 ? "+" : "−"}${fa(Math.abs(delta))}`}</td>
                    <td>{c.rank === null ? "—" : `${fa(c.rank)} از ${fa(c.classSize!)}`}</td>
                    <td><i className={`pill ${cls}`}>{label}</i></td>
                  </tr>
                );
              })}
              {courses.length === 0 && <tr><td colSpan={6}>در این بازه نمرهٔ منتشرشده‌ای ثبت نشده است.</td></tr>}
            </tbody>
          </table>

          <div className="rc-bottom">
            <div className="rc-teacher-note"><span>یادداشت دبیر راهنما</span><i /><i /></div>
            <div className="rc-sign rc-sign-min"><span>دبیر راهنما</span><span>معاون آموزشی</span><span>ولی هنرجو</span><span>مهر هنرستان</span></div>
          </div>
          <footer>میانگین از نمره‌های منتشرشدهٔ همین بازه است و جایگزین کارنامهٔ رسمی نوبت نیست · <PrintCenterTitle fallback={centerTitle} /></footer>
        </article>
      )}
    </div>
  );
}
