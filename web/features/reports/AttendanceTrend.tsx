"use client";
import { useState } from "react";
import { date, attendanceStatuses, type Attendance } from "./types";
const segments = [
  ["present", "present"],
  ["late", "late"],
  ["absent", "absent"],
  ["excused", "excused"],
  ["pending", "pending"],
  ["upcoming", "upcoming"],
  ["cancelled", "cancelled"],
  ["notHeld", "not_held"],
] as const;
export function AttendanceTrend({
  data,
  onSelect,
}: {
  data: Attendance;
  onSelect: (startsOn: string, endsOn: string) => void;
}) {
  const [expanded, Expand] = useState(false);
  const weeks = data.weeks,
    peak = Math.max(1, ...weeks.map((w) => w.summary.total));
  const visible = expanded ? weeks : weeks.slice(-6);
  if (!weeks.length) return null;
  return (
    <section className="attendance-trend" aria-label="روند هفتگی حضور">
      <div className="attendance-trend-heading">
        <div>
          <h3>روند هفتگی حضور</h3>
          <p>
            هفته از شنبه آغاز می‌شود. برای دیدن جلسات هر هفته، بازهٔ آن را انتخاب
            کنید.
          </p>
        </div>
        <small>مقیاس مشترک: {peak.toLocaleString("fa")} جلسه</small>
      </div>
      <ul className="attendance-trend-legend" aria-label="راهنمای نمودار">
        {segments.map(([key, status]) => (
          <li key={key}>
            <i aria-hidden data-status={status} />
            {attendanceStatuses[status]}
          </li>
        ))}
      </ul>
      <div className="attendance-trend-weeks">
        {visible.map((w) => {
          const s = w.summary;
          return (
            <div className="attendance-trend-week" key={w.startsOn}>
              <button
                className="attendance-trend-range"
                type="button"
                onClick={() => onSelect(w.startsOn, w.endsOn)}
                aria-label={`مشاهدهٔ جلسات ${date(w.startsOn)} تا ${date(w.endsOn)}`}
              >
                <span>
                  {date(w.startsOn)} تا {date(w.endsOn)}
                </span>
                <small>
                  {s.total.toLocaleString("fa")} جلسه ·{" "}
                  {s.presencePercent === null
                    ? "حضور قطعی ثبت نشده"
                    : `${(s.presencePercent / 100).toLocaleString("fa")}٪ حضور قطعی`}
                </small>
              </button>
              <div className="attendance-trend-values">
                <div className="attendance-trend-track" aria-hidden>
                  {segments.map(([key, status]) =>
                    s[key] > 0 ? (
                      <span
                        key={key}
                        data-status={status}
                        style={{ width: `${(s[key] / peak) * 100}%` }}
                      />
                    ) : null,
                  )}
                </div>
                <p>
                  {s.total
                    ? segments
                        .filter(([key]) => s[key] > 0)
                        .map(
                          ([key, status]) =>
                            `${attendanceStatuses[status]}: ${s[key].toLocaleString("fa")}`,
                        )
                        .join(" · ")
                    : "جلسه‌ای در این هفته ثبت نشده"}
                </p>
              </div>
            </div>
          );
        })}
      </div>
      {weeks.length > 6 && (
        <button
          type="button"
          className="report-secondary attendance-trend-expand"
          aria-expanded={expanded}
          onClick={() => Expand(!expanded)}
        >
          {expanded
            ? "فقط شش هفتهٔ آخر"
            : `نمایش تمام ${weeks.length.toLocaleString("fa")} هفته`}
        </button>
      )}
      <p className="report-note">
        روند شامل تمام وضعیت‌ها در بازه و درس انتخاب‌شده است؛ فیلتر وضعیتِ فهرست،
        نمودار را تغییر نمی‌دهد. هفتهٔ بدون جلسه با غیبت یا حضور صفر یکسان نیست.
      </p>
    </section>
  );
}
