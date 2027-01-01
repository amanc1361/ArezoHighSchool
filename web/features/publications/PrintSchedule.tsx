"use client";
import "../printing/printing.css";
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import {
  PrintBrandLogo,
  PrintCenterTitle,
  PrintWatermark,
} from "../printing/PrintBrand";
import { PrintButton } from "../printing/PrintButton";
import { PersianDateField } from "../../components/forms/PersianDateField";
import { date, clock } from "./types";
import type { components } from "../identity/schema";

export type PrintDocument = components["schemas"]["PrintDocument"];
type Session = PrintDocument["sessions"][number];
type Mode = "school" | "class" | "teacher" | "student";

const fa = (n: number) => n.toLocaleString("fa");
const WEEKDAYS = ["شنبه", "یکشنبه", "دوشنبه", "سه‌شنبه", "چهارشنبه", "پنجشنبه", "جمعه"];

/** Index 0 = Saturday … 6 = Friday, for a YYYY-MM-DD date. */
function weekdayIndex(day: string) {
  return (new Date(day + "T12:00:00Z").getUTCDay() + 1) % 7;
}
/** The Saturday that starts the week containing `day`. */
function weekStart(day: string) {
  const d = new Date(day + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() - weekdayIndex(day));
  return d.toISOString().slice(0, 10);
}
function addDays(day: string, n: number) {
  const d = new Date(day + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function CellSession({ s, mode }: { s: Session; mode: Mode }) {
  const cancelled = s.state === "cancelled";
  return (
    <div className={"sched-session" + (cancelled ? " is-cancelled" : "")}>
      <b>{s.snapshot.offeringTitle}</b>
      {mode === "teacher" ? (
        <span>{s.snapshot.classTitle}</span>
      ) : null}
      {mode !== "teacher" && s.snapshot.instructorTitles.length ? (
        <span>{s.snapshot.instructorTitles.join("، ")}</span>
      ) : null}
      {s.snapshot.spaceTitle ? <span className="sched-space">{s.snapshot.spaceTitle}</span> : null}
      {cancelled ? <em>لغوشده</em> : null}
    </div>
  );
}

/** Weekly matrix: rows are time slots, columns are the days present that week. */
function WeekGrid({ items, mode, week }: { items: Session[]; mode: Mode; week: string }) {
  const days = WEEKDAYS.map((title, i) => ({ title, day: addDays(week, i) })).filter(
    ({ day }) => items.some((s) => s.date === day),
  );
  const slots = Array.from(
    new Map(items.map((s) => [s.startMinute + "-" + s.endMinute, s])).values(),
  )
    .map((s) => ({ start: s.startMinute, end: s.endMinute }))
    .sort((a, b) => a.start - b.start || a.end - b.end);
  if (!days.length || !slots.length) return null;
  return (
    <div className="sched-week">
      <h3>
        هفتهٔ {date(days[0].day)} تا {date(days[days.length - 1].day)}
      </h3>
      <table className="sched-grid">
        <thead>
          <tr>
            <th scope="col" className="sched-slot-head">ساعت</th>
            {days.map(({ title, day }) => (
              <th scope="col" key={day}>
                {title}
                <small>{date(day)}</small>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {slots.map((slot) => (
            <tr key={slot.start + "-" + slot.end}>
              <th scope="row" className="sched-slot">
                <bdi>
                  {clock(slot.start)}–{clock(slot.end)}
                </bdi>
              </th>
              {days.map(({ day }) => {
                const cell = items.filter(
                  (s) => s.date === day && s.startMinute === slot.start && s.endMinute === slot.end,
                );
                return (
                  <td key={day} className={cell.length ? "" : "sched-empty-cell"}>
                    {cell.map((s) => (
                      <CellSession key={s.id} s={s} mode={mode} />
                    ))}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}


/** Short class label: drop the redundant «کلاس» prefix. */
function shortClass(title: string) {
  return title.replace(/^کلاس\s+/, "").trim() || title;
}
/** Teacher surname only, to keep one-page cells to a single line. */
function shortTeacher(title: string) {
  const parts = title.trim().split(/\s+/);
  return parts[parts.length - 1] || title;
}

/**
 * Whole-school weekly table on ONE A4 landscape page, per school spec:
 * COLUMNS are class names, ROWS are day names. Each cell is split into as
 * many equal sub-parts as that class has sessions that day; the whole grid
 * is divided by the MAXIMUM session count of any cell, so every day row has
 * the same height and every cell the same number of equal sub-parts
 * (empty sub-parts stay blank) — a uniform, even grid.
 */
function SchoolMatrix({ items }: { items: Session[] }) {
  const pattern = new Map<string, Session & { allCancelled: boolean }>();
  for (const s of items) {
    const key = [
      weekdayIndex(s.date), s.startMinute, s.endMinute, s.classId,
      s.snapshot.offeringTitle, s.snapshot.instructorTitles.join("،"),
    ].join("|");
    const prev = pattern.get(key);
    if (prev) prev.allCancelled = prev.allCancelled && s.state === "cancelled";
    else pattern.set(key, { ...s, allCancelled: s.state === "cancelled" });
  }
  const rows = Array.from(pattern.values());
  const dayIdx = Array.from(new Set(rows.map((s) => weekdayIndex(s.date)))).sort((a, b) => a - b);
  const classes = Array.from(
    new Map(rows.map((s) => [s.classId, s.snapshot.classTitle])).entries(),
  )
    .map(([id, title]) => ({ id, title }))
    .sort((a, b) => a.title.localeCompare(b.title, "fa"));
  const cellSessions = (d: number, classId: string) =>
    rows
      .filter((s) => weekdayIndex(s.date) === d && s.classId === classId)
      .sort((a, b) => a.startMinute - b.startMinute || a.endMinute - b.endMinute);
  // Uniform division: every cell gets exactly maxSessions equal sub-parts.
  const maxSessions = Math.max(
    1,
    ...dayIdx.flatMap((d) => classes.map((c) => cellSessions(d, c.id).length)),
  );
  // Fit estimate: ~158mm usable height, ~272mm usable width on A4 landscape.
  const byHeight = 158 / Math.max(1, dayIdx.length * maxSessions) / 0.60;
  const byWidth = 272 / Math.max(1, classes.length) / 3.55;
  const fontPt = Math.max(4.4, Math.min(8.4, byHeight, byWidth));
  return (
    <table
      className="sched-matrix sched-matrix--classes"
      style={
        {
          "--sched-font": fontPt.toFixed(2) + "pt",
          "--sched-parts": maxSessions,
        } as CSSProperties
      }
    >
      <thead>
        <tr>
          <th scope="col" className="sched-day-head">روز \ کلاس</th>
          {classes.map((c) => (
            <th scope="col" key={c.id} title={c.title}>{shortClass(c.title)}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {dayIdx.map((d) => (
          <tr key={d}>
            <th scope="row" className="sched-day">{WEEKDAYS[d]}</th>
            {classes.map((c) => {
              const sessions = cellSessions(d, c.id);
              return (
                <td key={c.id} className={sessions.length ? "" : "sched-empty-cell"}>
                  <div className="sched-cell-parts">
                    {Array.from({ length: maxSessions }, (_, i) => {
                      const s = sessions[i];
                      if (!s) return <div key={i} className="sched-part sched-part--empty" />;
                      return (
                        <div
                          key={s.id}
                          className={"sched-part" + (s.allCancelled ? " is-cancelled" : "")}
                          title={`${clock(s.startMinute)}–${clock(s.endMinute)} · ${s.snapshot.offeringTitle} · ${s.snapshot.instructorTitles.join("، ")}${s.snapshot.spaceTitle ? " · " + s.snapshot.spaceTitle : ""}`}
                        >
                          <bdi className="sched-part-time">{clock(s.startMinute)}</bdi>
                          <b>{s.snapshot.offeringTitle}</b>
                          {s.snapshot.instructorTitles.length ? (
                            <em>{s.snapshot.instructorTitles.map(shortTeacher).join("،")}</em>
                          ) : null}
                          {s.allCancelled ? <em className="sched-cancelled-tag">لغو</em> : null}
                        </div>
                      );
                    })}
                  </div>
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Weeks({ items, mode }: { items: Session[]; mode: Mode }) {
  const weeks = Array.from(new Set(items.map((s) => weekStart(s.date)))).sort();
  return (
    <>
      {weeks.map((week) => (
        <WeekGrid
          key={week}
          week={week}
          mode={mode}
          items={items.filter((s) => weekStart(s.date) === week)}
        />
      ))}
    </>
  );
}

export function PrintSchedule({
  document,
  center,
}: {
  document: PrintDocument;
  center: string;
}) {
  const [mode, setMode] = useState<Mode>("school"),
    [resource, setResource] = useState(""),
    [margins, setMargins] = useState({ t: 5, b: 5, r: 6, l: 6 }),
    [start, setStart] = useState(document.publication.startsOn),
    [end, setEnd] = useState(document.publication.endsOn),
    [cancelled, setCancelled] = useState(false),
    [county, setCounty] = useState("");

  useEffect(() => {
    fetch(`/api/sites/${encodeURIComponent(center)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.content?.county) setCounty(d.content.county);
      })
      .catch(() => {});
  }, [center]);

  const { classes, teachers, students } = useMemo(() => {
    const classes = new Map<string, string>(),
      teachers = new Map<string, string>(),
      students = new Map<string, string>();
    for (const s of document.sessions) {
      classes.set(s.classId, s.snapshot.classTitle);
      s.instructorIds.forEach((id, i) =>
        teachers.set(id, s.snapshot.instructorTitles[i] || "دبیر"),
      );
    }
    for (const st of document.students ?? []) students.set(st.id, st.name);
    const sortFa = (m: Map<string, string>) =>
      new Map(Array.from(m).sort((a, b) => a[1].localeCompare(b[1], "fa")));
    return { classes: sortFa(classes), teachers: sortFa(teachers), students: sortFa(students) };
  }, [document]);

  const options =
    mode === "class" ? classes : mode === "teacher" ? teachers : students;
  const resourceLabel =
    mode === "class" ? "کلاس" : mode === "teacher" ? "دبیر" : "دانش‌آموز";
  const valid =
    !!start &&
    !!end &&
    start <= end &&
    start >= document.publication.startsOn &&
    end <= document.publication.endsOn;
  const items = document.sessions.filter(
    (s) =>
      valid &&
      s.date >= start &&
      s.date <= end &&
      (cancelled || s.state !== "cancelled") &&
      (mode === "school" ||
        (mode === "class"
          ? s.classId === resource
          : mode === "teacher"
            ? s.instructorIds.includes(resource)
            : (s.studentIds ?? []).includes(resource))),
  );
  const modeTitle =
    mode === "school"
      ? "برنامهٔ کل مدرسه"
      : "برنامهٔ " + resourceLabel + (options.get(resource) ? " · " + options.get(resource) : "");

  return (
    <section className="schedule-print">
      <div className="print-controls" data-no-print>
        <div>
          <h2>آماده‌سازی چاپ برنامه</h2>
          <p>
            خروجی از نسخهٔ قطعی است. برنامهٔ کل مدرسه مینیمال و در یک برگهٔ
            A4 افقی جا می‌شود؛ برای ذخیرهٔ PDF از پنجرهٔ چاپ مرورگر استفاده کنید.
          </p>
        </div>
        <div className="print-fields">
          <label>
            نوع برنامه
            <select
              aria-label="نوع برنامه"
              value={mode}
              onChange={(e) => {
                setMode(e.target.value as Mode);
                setResource("");
              }}
            >
              <option value="school">کل مدرسه</option>
              <option value="class">یک کلاس</option>
              <option value="teacher">یک دبیر</option>
              <option value="student">یک دانش‌آموز</option>
            </select>
          </label>
          {mode === "school" ? (
            <fieldset className="print-margins">
              <legend>حاشیهٔ برگه (میلی‌متر)</legend>
              {(
                [
                  ["t", "بالا"],
                  ["b", "پایین"],
                  ["r", "راست"],
                  ["l", "چپ"],
                ] as const
              ).map(([key, label]) => (
                <label key={key}>
                  {label}
                  <input
                    type="number"
                    min={0}
                    max={20}
                    step={1}
                    aria-label={"حاشیهٔ " + label}
                    value={margins[key]}
                    onChange={(e) =>
                      setMargins((m) => ({
                        ...m,
                        [key]: Math.max(0, Math.min(20, Number(e.target.value) || 0)),
                      }))
                    }
                  />
                </label>
              ))}
            </fieldset>
          ) : (
            <label>
              {resourceLabel}
              <select
                aria-label={resourceLabel}
                value={resource}
                onChange={(e) => setResource(e.target.value)}
              >
                <option value="">انتخاب کنید</option>
                {Array.from(options).map(([id, title]) => (
                  <option key={id} value={id}>
                    {title}
                    {Array.from(options.values()).filter((v) => v === title).length > 1
                      ? ` · ${id.slice(0, 8)}`
                      : ""}
                  </option>
                ))}
              </select>
            </label>
          )}
          <PersianDateField
            label="از تاریخ"
            value={start}
            onChange={setStart}
            min={document.publication.startsOn}
            max={document.publication.endsOn}
          />
          <PersianDateField
            label="تا تاریخ"
            value={end}
            onChange={setEnd}
            min={start}
            max={document.publication.endsOn}
          />
          <label className="print-checkbox">
            <input
              type="checkbox"
              checked={cancelled}
              onChange={(e) => setCancelled(e.target.checked)}
            />
            نمایش جلسات لغوشده
          </label>
        </div>
        <div className="print-action-row">
          <span role="status">
            {fa(items.length)} جلسه برای چاپ · {fa(document.sessions.length)} جلسه در نسخه
            {mode === "student" && !students.size
              ? " · در این نسخه دانش‌آموزی ثبت نشده است"
              : ""}
          </span>
          <div>
            <button
              type="button"
              className="print-reset"
              onClick={() => {
                setMode("school");
                setResource("");
                setMargins({ t: 5, b: 5, r: 6, l: 6 });
                setStart(document.publication.startsOn);
                setEnd(document.publication.endsOn);
                setCancelled(false);
              }}
            >
              بازنشانی فیلترها
            </button>
            <PrintButton
              key={[document.publication.id, mode, resource, start, end, cancelled].join(":")}
              disabled={!items.length}
              label="چاپ برنامه / ذخیرهٔ PDF"
            />
          </div>
        </div>
      </div>

      <article
        className={"sched-sheet print-doc" + (mode === "school" ? " sched-sheet--school" : "")}
        data-print-document
        style={
          mode === "school"
            ? ({
                "--sched-mt": margins.t + "mm",
                "--sched-mb": margins.b + "mm",
                "--sched-mr": margins.r + "mm",
                "--sched-ml": margins.l + "mm",
              } as CSSProperties)
            : undefined
        }
      >
        <PrintWatermark />
        <header className={"sched-official" + (mode === "school" ? " sched-official--slim" : "")}>
          <div className="po-side">
            <p>
              <span>نوع برنامه:</span>
              <b>{modeTitle}</b>
            </p>
            <p>
              <span>بازهٔ برنامه:</span>
              <b>{valid ? date(start) + " تا " + date(end) : "—"}</b>
            </p>
            <p>
              <span>تعداد جلسه:</span>
              <b>{fa(items.length)}</b>
            </p>
          </div>
          <div className="po-center">
            <PrintBrandLogo />
            <p className="po-org">
              آموزش و پرورش شهرستان {county || "…………"}
            </p>
            <p className="po-school">
              <PrintCenterTitle fallback="هنرستان آرزو" />
            </p>
            <h1>برنامهٔ هفتگی آموزشی · {document.publication.title}</h1>
          </div>
          <div className="po-side">
            <p>
              <span>نسخهٔ طرح:</span>
              <b>{fa(document.publication.planRevision)}</b>
            </p>
            <p>
              <span>تاریخ انتشار:</span>
              <b>
                {new Date(document.publication.publishedAt).toLocaleDateString("fa-IR", {
                  timeZone: document.publication.timezone,
                })}
              </b>
            </p>
            <p>
              <span>وضعیت نسخه:</span>
              <b>
                {document.publication.status === "published"
                  ? "منتشرشده"
                  : "جلسات آینده لغو شده‌اند"}
              </b>
            </p>
          </div>
        </header>

        {!items.length ? (
          <p className="print-empty">
            {!valid
              ? "بازهٔ تاریخ را کامل و در محدودهٔ این نسخه وارد کنید."
              : mode !== "school" && !resource
                ? `برای نمایش برنامه، ${resourceLabel} را انتخاب کنید.`
                : "در این انتخاب جلسه‌ای وجود ندارد. بازه یا فیلترها را تغییر دهید؛ جلسه‌های لغوشده با گزینهٔ بالا قابل نمایش‌اند."}
          </p>
        ) : mode === "school" ? (
          <SchoolMatrix items={items} />
        ) : (
          <Weeks items={items} mode={mode} />
        )}

        <footer className={"sched-footnote" + (mode === "school" ? " sched-footnote--slim" : "")}>
          زمان‌ها مطابق منطقهٔ زمانی مرکز ({document.publication.timezone}) هستند.
          جلسات لغوشده برنامهٔ قابل اجرا محسوب نمی‌شوند. این سند فقط همین نسخه را
          پوشش می‌دهد؛ نسخه‌های جایگزین و جبرانی جداگانه چاپ می‌شوند.
          <span>
            شناسهٔ نسخه: <bdi>{document.publication.id}</bdi>
          </span>
        </footer>
      </article>
    </section>
  );
}
