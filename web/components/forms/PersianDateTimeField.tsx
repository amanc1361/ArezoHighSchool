"use client";
import { PersianDateField } from "./PersianDateField";
import { useEffect, useState, useRef } from "react";
export function PersianDateTimeField({
  label,
  value,
  onChange,
  disabled,
  compact,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  compact?: boolean;
}) {
  const emitted = useRef(value);
  const [date, D] = useState(value.slice(0, 10)),
    [clock, C] = useState(value.slice(11) || "09:00");
  useEffect(() => {
    if (value !== emitted.current) {
      emitted.current = value;
      D(value.slice(0, 10));
      C(value.slice(11) || "09:00");
    }
  }, [value]);
  return (
    <fieldset className="persian-datetime" disabled={disabled}>
      <legend>{label}</legend>
      <div>
        <PersianDateField
          label={label + " — تاریخ شمسی"}
          visibleLabel={compact ? "تاریخ شمسی" : undefined}
          value={date}
          disabled={disabled}
          onChange={(date) => {
            D(date);
            emitted.current = date ? date + "T" + clock : "";
            onChange(emitted.current);
          }}
        />
        <label>
          ساعت
          <input
            aria-label={label + " — ساعت"}
            type="time"
            required
            value={clock}
            onChange={(event) => {
              C(event.target.value);
              emitted.current =
                date && event.target.value
                  ? date + "T" + event.target.value
                  : "";
              onChange(emitted.current);
            }}
          />
        </label>
      </div>
    </fieldset>
  );
}
