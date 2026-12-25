"use client";

import Link from "next/link";
import { useEffect, useId, useState } from "react";
import { addDays } from "../../lib/persian-date";
import { NavIcon } from "./NavIcon";
import { read } from "../attendance/types";
import type { components } from "../identity/schema";

type Report = components["schemas"]["AttendanceDailyReport"];
type Summary = Report["summary"];
const numeral = (n: number) => n.toLocaleString("fa-IR");
const day = (date: string) => new Date(date + "T12:00:00Z");
const weekday = (date: string) => day(date).toLocaleDateString("fa-IR", { weekday: "long", timeZone: "UTC" });
const metrics = [
  ["present", "حضور ثبت‌شده", "attended"], ["absent", "غیبت در یک یا چند جلسه", "absent"],
  ["late", "تأخیر ثبت‌شده", "clock"], ["pending", "دفتر ناقص یا نهایی‌نشده", "notebook"],
] as const;
const portions = [
  ["present", "حضور به‌موقع", "navigation"], ["late", "حضور با تأخیر", "highlight"],
  ["absent", "غیبت", "action"], ["excused", "غیبت موجه", "focus"],
] as const;
const sample = { present: 270, late: 18, absent: 12, pending: 3 };
const sampleWeeks = [[88, 93, 90, 97, 94, 99, 96], [92, 95, 98, 94, 96, 91, 94]];

function rate(summary: Summary) {
  const total = portions.reduce((sum, [key]) => sum + (summary[key] ?? 0), 0);
  return total ? Math.round(100 * ((summary.present ?? 0) + (summary.late ?? 0)) / total) : null;
}

function Trend({ today, summary, center, demo }: { today: string; summary: Summary; center: string; demo: boolean }) {
  const [previous, setPrevious] = useState(false);
  const [rates, setRates] = useState<Record<string, number | null>>({ [today]: rate(summary) });
  const [loaded, setLoaded] = useState<{ week: string; failed: boolean }>();
  const [attempt, retry] = useState(0);
  const gradient = useId();
  const start = addDays(today, -((day(today).getUTCDay() + 1) % 7) - (previous ? 7 : 0));
  const dates = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  useEffect(() => {
    if (demo) return;
    const controller = new AbortController();
    setLoaded(undefined);
    async function load() {
      const days = Array.from({ length: 7 }, (_, i) => addDays(start, i)).filter(date => date < today);
      let failed = false;
      const values: Record<string, number | null> = {};
      for (let i = 0; i < days.length; i += 2) {
        if (controller.signal.aborted) return;
        await Promise.all(days.slice(i, i + 2).map(async (date) => {
          try {
            const report = await read<Report>("/api/centers/" + encodeURIComponent(center) + "/attendance/daily?date=" + date, controller.signal);
            values[date] = rate(report.summary);
          } catch {
            failed = true;
          }
        }));
      }
      if (!controller.signal.aborted) {
        setRates({ ...values, [today]: rate(summary) });
        setLoaded({ week: start, failed });
      }
    }
    void load();
    return () => controller.abort();
  }, [start, today, center, demo, summary, attempt]);

  const series = demo ? sampleWeeks[Number(previous)] : dates.map(date => rates[date] ?? null);
  const valid = series.filter((n): n is number => n !== null);
  const loading = !demo && loaded?.week !== start;
  const failed = !demo && loaded?.week === start && loaded.failed;
  const min = Math.max(0, Math.min(80, Math.floor((Math.min(...valid) - 1) / 20) * 20));
  const points = series.map((n, i) => n === null ? null : ({ x: 600 - i * 100, y: (100 - n) * 168 / (100 - min), n }));
  const lines: string[] = [];
  points.forEach((point, index) => {
    if (!point) return;
    const prev = points[index - 1];
    if (!prev) lines.push("M" + point.x + " " + point.y);
    else lines[lines.length - 1] += ` C${point.x + 50} ${prev.y} ${point.x + 50} ${point.y} ${point.x} ${point.y}`;
  });
  return <section className="school-panel school-trend">
    <header><h3>روند حضور هنرجویان</h3>
      <select aria-label="بازهٔ روند حضور" value={previous ? "last" : "current"} onChange={event => setPrevious(event.target.value === "last")}>
        <option value="current">این هفته</option><option value="last">هفتهٔ قبل</option>
      </select>
    </header>
    <p className="school-average" title="میانگین درصد حضور به‌موقع و با تأخیر در روزهای دارای وضعیت قطعی">
      <strong>{valid.length && !loading ? numeral(Math.round(valid.reduce((a,b) => a+b, 0) / valid.length)) + "٪" : "—"}</strong> میانگین حضور
    </p>
    {loading ? <p className="school-empty" role="status">در حال دریافت روند حضور…</p> : valid.length ?
      <div className="school-plot">
        <svg viewBox="-10 -10 620 188" preserveAspectRatio="none" aria-hidden="true">
          <defs><linearGradient id={gradient} x1="0" x2="0" y1="0" y2="1">
            <stop stopColor="var(--action)" stopOpacity=".2"/><stop offset="1" stopColor="var(--action)" stopOpacity=".01"/>
          </linearGradient></defs>
          {[0,1,2,3,4].map(i => <path key={i} d={`M0 ${i*42}H600`} stroke="var(--border)" strokeDasharray="5 5"/>)}
          {lines.map(line => {
            const coords = line.split(" ");
            return <g key={line}>
              <path d={line + " V168 H" + coords[0].slice(1) + " Z"} fill={"url(#" + gradient + ")"}/>
              <path d={line} fill="none" stroke="var(--action)" strokeWidth="3" vectorEffect="non-scaling-stroke"/>
            </g>;
          })}
        </svg>
        <div className="school-axis">{[0,1,2,3,4].map(i => <span key={i}>{numeral(100 - (100-min)*i/4)}٪</span>)}</div>
        <div className="school-days">{dates.map((date,i) => {
          const point = points[i];
          return <div key={date}>
            {point && <span tabIndex={0} style={{ top: point.y / 168 * 100 + "%" }} aria-label={weekday(date) + " " + numeral(point.n) + " درصد"}>{numeral(point.n)}٪</span>}
            <small>{weekday(date)}</small>
          </div>;
        })}</div>
      </div> : !failed && <p className="school-empty">هنوز حضور قطعی برای این هفته ثبت نشده است.</p>}
    {failed && !demo && <p role="alert">گزارش بعضی روزها دریافت نشد. <button onClick={() => { setLoaded(undefined); retry(v => v + 1); }}>تلاش دوباره</button></p>}
  </section>;
}

export function AttendanceOverview({ today, summary, center, deputy }: {
  today: string; summary: Summary; center: string; deputy: boolean;
}) {
  const [demo, setDemo] = useState(false);
  const stats: Summary = demo ? sample : summary;
  const total = portions.reduce((sum, [key]) => sum + (stats[key] ?? 0), 0);
  const root = "/workspace/" + encodeURIComponent(center) + "/attendance/daily?date=" + today;
  const legend = portions.filter(([key]) => key !== "excused" || stats.excused);
  return <>
    <button className="school-demo" role="switch" aria-checked={demo} onClick={() => setDemo(v => !v)}>
      دادهٔ نمونه <span aria-hidden="true"/>
    </button>
    <section className="school-stats" aria-label="حضور روزانهٔ مدرسه">
      <header><h2>{deputy ? "پیگیری حضور امروز" : "وضعیت امروز مدرسه"}</h2>
        <time dateTime={today}><NavIcon name="calendar"/>{weekday(today) + "، " + day(today).toLocaleDateString("fa-IR", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}</time>
      </header>
      <div className="school-metrics">{metrics.map(([key,label,icon]) => {
        const value = (stats[key] ?? 0) + (key === "present" ? stats.late ?? 0 : 0);
        const content = <><div><h3>{label}</h3><strong>{numeral(value)}</strong></div><i><NavIcon name={icon}/></i></>;
        return demo ? <div key={key}>{content}</div> : <Link key={key} href={key === "present" ? root : root + "&status=" + key}>{content}</Link>;
      })}</div>
      <div className="school-charts">
        <Trend today={today} summary={summary} center={center} demo={demo}/>
        <section className="school-panel school-distribution">
          <h3>وضعیت حضور امروز</h3>
          <div className="school-ring" title="هنرجویان با وضعیت قطعی">
            <svg viewBox="0 0 100 100" aria-hidden="true">
              <circle cx="50" cy="50" r="44" stroke="var(--canvas)"/>
              {legend.map(([key,,color],i) => {
                if (!stats[key]) return null;
                const share = stats[key] / total * 100;
                const offset = legend.slice(0,i).reduce((sum,[k]) => sum + (stats[k] ?? 0),0) / total * 100;
                return <circle key={key} cx="50" cy="50" r="44" pathLength="100" stroke={`var(--${color})`}
                  strokeDasharray={Math.max(share * .6, share - .7) + " 100"} strokeDashoffset={-offset}/>;
              })}
            </svg>
            <strong>{numeral(total)}</strong><small>هنرجو</small>
          </div>
          <ul>{legend.map(([key,label,color]) => {
            const content = <><i style={{ background: "var(--"+color+")" }}/>{label}<b>{numeral(stats[key] ?? 0)}</b></>;
            return <li key={key}>{demo ? <span>{content}</span> : <Link href={root + "&status=" + key}>{content}</Link>}</li>;
          })}</ul>
        </section>
      </div>
      {!demo && (summary.total ?? 0) !== total && <Link className="school-total" href={root}>{numeral(summary.total ?? 0)} هنرجو در گزارش روزانه · نمودار فقط وضعیت‌های قطعی را نشان می‌دهد.</Link>}
    </section>
  </>;
}
