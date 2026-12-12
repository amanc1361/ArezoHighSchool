"use client";
import type { WeeklyRange } from "./types";
import { days, clock } from "./types";
import { TimeRanges } from "./TimeRanges";
import { useState } from "react";
export function WeeklyAvailability({
  value,
  preference = false,
  onChange,
}: {
  value: WeeklyRange[];
  preference?: boolean;
  onChange: (v: WeeklyRange[]) => void;
}) {
  const [day, setDay] = useState(value[0]?.day ?? 0),
    selected = value.filter((r) => r.day === day);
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
      </div>
      <div className="instructor-week-summary">
        <h3>خلاصهٔ هفته</h3>
        {days.map((name, i) => (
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
    </>
  );
}
