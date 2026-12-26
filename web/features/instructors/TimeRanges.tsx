"use client";
import type { TimeRange } from "./types";
import { clock, minutes } from "./types";
export function TimeRanges({
  ranges,
  onChange,
  label,
}: {
  ranges: TimeRange[];
  onChange: (v: TimeRange[]) => void;
  label: string;
}) {
  return (
    <div className="instructor-ranges">
      {ranges.map((r, i) => (
        <div className="instructor-range" key={i}>
          <label>
            از ساعت
            <input
              type="time"
              required
              aria-label={label + " — شروع " + (i + 1).toLocaleString("fa")}
              value={clock(r.start)}
              onChange={(e) => {
                if (e.target.value)
                  onChange(
                    ranges.map((x, j) =>
                      i === j ? { ...x, start: minutes(e.target.value) } : x,
                    ),
                  );
              }}
            />
          </label>
          <label>
            تا ساعت
            <input
              type="time"
              required
              aria-label={label + " — پایان " + (i + 1).toLocaleString("fa")}
              value={clock(r.end === 1440 ? 0 : r.end)}
              onChange={(e) => {
                if (e.target.value)
                  onChange(
                    ranges.map((x, j) =>
                      i === j ? { ...x, end: minutes(e.target.value) || 1440 } : x,
                    ),
                  );
              }}
            />
          </label>
          <button
            type="button"
            className="instructor-remove"
            aria-label={
              "حذف بازهٔ " + label + " " + (i + 1).toLocaleString("fa")
            }
            onClick={() => onChange(ranges.filter((_, j) => j !== i))}
          >
            ×
          </button>
        </div>
      ))}
      {ranges.length < 10 && (
        <button
          type="button"
          className="instructor-text-action"
          onClick={() => onChange([...ranges, { start: 8 * 60, end: 10 * 60 }])}
        >
          + افزودن بازهٔ زمانی
        </button>
      )}
    </div>
  );
}
