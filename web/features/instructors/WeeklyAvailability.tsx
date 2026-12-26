"use client";
import type { WeeklyRange } from "./types";
import { days, clock } from "./types";
import { TimeRanges } from "./TimeRanges";
import { useId, useState } from "react";
export function WeeklyAvailability({
  value,
  preference = false,
  quickCopy = false,
  onChange,
}: {
  value: WeeklyRange[];
  preference?: boolean;
  quickCopy?: boolean;
  onChange: (v: WeeklyRange[]) => void;
}) {
  const [day, setDay] = useState(value[0]?.day ?? 0),
    selected = value.filter((r) => r.day === day);
  const copyId = useId();
  const copyDays = days.flatMap((name, i) => i !== day && value.some((r) => r.day === i) ? [{ name, day: i }] : []);
  return (
    <>
      <div className="instructor-days" role="group" aria-label={preference ? "روزهای ترجیح زمانی" : "روزهای هفته"}>
        {days.map((name, i) => (
          <button
            type="button"
            key={i}
            aria-pressed={day === i}
            onClick={() => setDay(i)}
          >
            <strong>{name}</strong>
            <small>
              {value.some((r) => r.day === i)
                ? value.filter((r) => r.day === i).length.toLocaleString("fa") +
                  " بازه"
                : "تعریف نشده"}
            </small>
          </button>
        ))}
      </div>
      <div className="instructor-day-editor">
        <div className="instructor-section-title">
          <h3>{preference ? "ترجیح زمانی" : "زمان آزاد"} {days[day]}</h3>
          <span>{selected.length.toLocaleString("fa")} بازه</span>
        </div>
        {!selected.length && <p>{preference ? "در این روز ترجیحی ثبت نشده است." : "در این روز هنوز زمان آزادی ثبت نشده است."}</p>}
        <TimeRanges
          ranges={selected}
          label={(preference ? "ترجیح " : "") + days[day]}
          onChange={(ranges) =>
            onChange([
              ...value.filter((r) => r.day !== day),
              ...ranges.map((r) => ({ ...r, day })),
            ])
          }
        />
        {quickCopy && !selected.length && copyDays.length > 0 && (
          <div className="instructor-copy-day">
            <label htmlFor={copyId}>کپی بازه‌های یک روز دیگر</label>
            <select id={copyId} value="" onChange={(event) => {
              const source = Number(event.target.value);
              onChange([...value, ...value.filter((r) => r.day === source).map((r) => ({ ...r, day }))]);
            }}>
              <option value="" disabled>انتخاب روز</option>
              {copyDays.map((item) => <option key={item.day} value={item.day}>{item.name}</option>)}
            </select>
          </div>
        )}
      </div>
      {(!quickCopy || value.length > 0) && <AvailabilitySummary value={value} preference={preference} onlyFilled={quickCopy} />}
    </>
  );
}

export function AvailabilitySummary({ value, preference = false, compact = false, onlyFilled = compact }: {
  value: WeeklyRange[];
  preference?: boolean;
  compact?: boolean;
  onlyFilled?: boolean;
}) {
  return (
      <div className="instructor-week-summary">
        {!compact && <h3>خلاصهٔ هفته</h3>}
        {days.map((name, i) => (
          (!onlyFilled || value.some((r) => r.day === i)) &&
          <div key={i}>
            <strong>{name}</strong>
            <span>
              {value
                .filter((r) => r.day === i)
                .sort((a, b) => a.start - b.start)
                .map((r) => clock(r.start) + " تا " + clock(r.end))
                .join("، ") || (preference ? "بدون ترجیح در این روز" : "بدون زمان آزاد")}
            </span>
          </div>
        ))}
      </div>
  );
}
