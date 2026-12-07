"use client";
import { useRef, useState } from "react";
import { PersianDateField } from "../../components/forms/PersianDateField";
import { TimeRanges } from "./TimeRanges";
import type { Exception } from "./types";
export function DateExceptions({
  value,
  onChange,
}: {
  value: Exception[];
  onChange: (v: Exception[]) => void;
}) {
  const nextKey = useRef(value.length);
  const [keys, setKeys] = useState(() => value.map((_, i) => i));
  return (
    <>
      <p className="instructor-help">
        در تاریخ مشخص، این زمان‌ها جایگزین کامل برنامهٔ هفتگی همان روز می‌شوند.
        برای روز تعطیل، هیچ بازه‌ای اضافه نکنید.
      </p>
      {value.map((item, i) => (
        <section key={keys[i]} className="instructor-exception">
          <div className="instructor-section-title">
            <h3>استثنای {(i + 1).toLocaleString("fa")}</h3>
            <button
              type="button"
              className="instructor-remove"
              aria-label={"حذف استثنای " + (i + 1).toLocaleString("fa")}
              onClick={() => {
                setKeys(keys.filter((_, j) => i !== j));
                onChange(value.filter((_, j) => i !== j));
              }}
            >
              ×
            </button>
          </div>
          <PersianDateField
            label={"تاریخ استثنای " + (i + 1).toLocaleString("fa")}
            value={item.date}
            onChange={(date) =>
              onChange(value.map((x, j) => (i === j ? { ...x, date } : x)))
            }
          />
          <label>
            توضیح
            <input
              maxLength={1000}
              value={item.reason}
              onChange={(e) =>
                onChange(
                  value.map((x, j) =>
                    i === j ? { ...x, reason: e.target.value } : x,
                  ),
                )
              }
              placeholder="مثلاً مرخصی یا تغییر ساعت حضور"
            />
          </label>
          <div className="instructor-exception-state">
            {item.ranges.length
              ? "حضور فقط در بازه‌های زیر"
              : "عدم دسترس‌پذیری در تمام روز"}
          </div>
          <TimeRanges
            ranges={item.ranges}
            label={"استثنای " + (i + 1).toLocaleString("fa")}
            onChange={(ranges) =>
              onChange(value.map((x, j) => (i === j ? { ...x, ranges } : x)))
            }
          />
        </section>
      ))}
      {value.length < 366 && (
        <button
          type="button"
          className="instructor-secondary"
          onClick={() => {
            setKeys([...keys, nextKey.current++]);
            onChange([...value, { date: "", reason: "", ranges: [] }]);
          }}
        >
          + افزودن استثنای تاریخ
        </button>
      )}
    </>
  );
}
