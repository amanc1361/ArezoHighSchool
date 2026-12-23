"use client";
import { PrintBrandLogo, PrintCenterTitle } from "../printing/PrintBrand";
import { PrintButton } from "../printing/PrintButton";
import { PersianDateField } from "../../components/forms/PersianDateField";
import { useState } from "react";
import { date, clock } from "./types";
import type { components } from "../identity/schema";
export type PrintDocument = components["schemas"]["PrintDocument"];
export function PrintSchedule({ document }: { document: PrintDocument }) {
  const [mode, setMode] = useState("school"),
    [resource, setResource] = useState(""),
    [start, setStart] = useState(document.publication.startsOn),
    [end, setEnd] = useState(document.publication.endsOn),
    [cancelled, setCancelled] = useState(false);
  const classes = new Map<string, string>(),
    teachers = new Map<string, string>();
  for (const s of document.sessions) {
    classes.set(s.classId, s.snapshot.classTitle);
    s.instructorIds.forEach((id, i) =>
      teachers.set(id, s.snapshot.instructorTitles[i] || "دبیر"),
    );
  }
  const options = mode === "class" ? classes : teachers;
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
          : s.instructorIds.includes(resource))),
  );
  const days = Array.from(new Set(items.map((s) => s.date)));
  return (
    <section className="schedule-print" data-print-document>
      <div className="print-controls" data-no-print>
        <div>
          <h2>آماده‌سازی چاپ</h2>
          <p>
            خروجی از نسخهٔ قطعی است. برای ذخیرهٔ PDF از پنجرهٔ چاپ مرورگر استفاده
            کنید.
          </p>
        </div>
        <div className="print-fields">
          <label>
            نوع برنامه
            <select
              aria-label="نوع برنامه"
              value={mode}
              onChange={(e) => {
                setMode(e.target.value);
                setResource("");
              }}
            >
              <option value="school">کل مدرسه</option>
              <option value="class">یک کلاس</option>
              <option value="teacher">یک دبیر</option>
            </select>
          </label>
          {mode !== "school" && (
            <label>
              {mode === "class" ? "کلاس" : "دبیر"}
              <select
                aria-label={mode === "class" ? "کلاس" : "دبیر"}
                value={resource}
                onChange={(e) => setResource(e.target.value)}
              >
                <option value="">انتخاب کنید</option>
                {Array.from(options).map(([id, title]) => (
                  <option key={id} value={id}>
                    {title}
                    {Array.from(options.values()).filter((v) => v === title)
                      .length > 1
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
            {items.length.toLocaleString("fa")} جلسه برای چاپ ·{" "}
            {document.sessions.length.toLocaleString("fa")} جلسه در نسخه
          </span>
          <div>
            <button
              type="button"
              className="print-reset"
              onClick={() => {
                setMode("school");
                setResource("");
                setStart(document.publication.startsOn);
                setEnd(document.publication.endsOn);
                setCancelled(false);
              }}
            >
              بازنشانی فیلترها
            </button>
            <PrintButton key={[document.publication.id,mode,resource,start,end,cancelled].join(":")} disabled={!items.length} />
          </div>
        </div>
      </div>
      <header className="print-heading"><PrintBrandLogo/><p><PrintCenterTitle/></p>
        <span>برنامهٔ قطعی آموزشی</span>
        <h1>{document.publication.title}</h1>
        <p>
          {mode === "school"
            ? "کل مدرسه"
            : options.get(resource) || "منبع انتخاب نشده"}{" "}
          ·{" "}
          {valid ? (
            <>
              {date(start)} تا {date(end)}
            </>
          ) : (
            "بازهٔ تاریخ کامل و معتبر نیست"
          )}
        </p>
        <small>
          نسخهٔ طرح {document.publication.planRevision.toLocaleString("fa")} ·
          انتشار{" "}
          {new Date(document.publication.publishedAt).toLocaleString("fa-IR", {
            timeZone: document.publication.timezone,
          })}{" "}
          · منطقهٔ زمانی {document.publication.timezone}
        </small>
        <small>
          شناسهٔ نسخه: <bdi>{document.publication.id}</bdi>
        </small>
      </header>
      {!items.length && (
        <p className="print-empty">
          {!valid
            ? "بازهٔ تاریخ را کامل و در محدودهٔ این نسخه وارد کنید."
            : mode !== "school" && !resource
              ? mode === "class"
                ? "برای نمایش برنامه، کلاس را انتخاب کنید."
                : "برای نمایش برنامه، دبیر را انتخاب کنید."
              : "در این انتخاب جلسه‌ای وجود ندارد. بازه یا فیلترها را تغییر دهید؛ جلسه‌های لغوشده با گزینهٔ بالا قابل نمایش‌اند."}
        </p>
      )}
      {days.map((day) => (
        <section className="print-day" key={day}>
          <h2>
            {new Date(day + "T12:00:00Z").toLocaleDateString("fa-IR", {
              weekday: "long",
              timeZone: "UTC",
            })}{" "}
            · {date(day)}
          </h2>
          <table>
            <thead>
              <tr>
                <th scope="col">ساعت</th>
                <th>کلاس</th>
                <th>درس</th>
                <th>دبیر</th>
                <th>فضا</th>
                <th>وضعیت</th>
              </tr>
            </thead>
            <tbody>
              {items
                .filter((s) => s.date === day)
                .map((s) => (
                  <tr
                    key={s.id}
                    className={s.state === "cancelled" ? "print-cancelled" : ""}
                  >
                    <td>
                      <bdi>
                        {clock(s.startMinute)}–{clock(s.endMinute)}
                      </bdi>
                    </td>
                    <td>{s.snapshot.classTitle}</td>
                    <td>
                      {s.snapshot.offeringTitle}
                      <small>
                        {s.teachingMinutes.toLocaleString("fa")} دقیقه تدریس
                      </small>
                    </td>
                    <td>{s.snapshot.instructorTitles.join("، ")}</td>
                    <td>{s.snapshot.spaceTitle}</td>
                    <td>{s.state === "cancelled" ? "لغوشده" : "برقرار"}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </section>
      ))}
      <footer className="print-footnote">
        زمان‌ها مطابق منطقهٔ زمانی مرکز هستند. جلسات لغوشده، برنامهٔ قابل اجرا
        محسوب نمی‌شوند. این سند فقط همین نسخه را پوشش می‌دهد؛ نسخه‌های جایگزین و
        جبرانی جداگانه چاپ می‌شوند.
      </footer>
    </section>
  );
}
