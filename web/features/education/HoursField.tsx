"use client";
import { useState } from "react";
import { normalizeDigits } from "../../lib/locale";
export function HoursField({
  label,
  minutes,
  unitMinutes,
  onChange,
}: {
  label: string;
  minutes: number;
  unitMinutes: number;
  onChange: (minutes: number) => void;
}) {
  const [text, setText] = useState(String(minutes / unitMinutes));
  return (
    <label>
      {label}
      <input
        required
        inputMode="decimal"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          const hours = Number(
              normalizeDigits(e.target.value).replace("٫", "."),
            ),
            next = hours * unitMinutes,
            valid =
              Number.isFinite(hours) &&
              hours >= 0 &&
              Math.abs(next - Math.round(next)) < 0.000001;
          e.target.setCustomValidity(
            valid
              ? ""
              : "ساعت را طوری وارد کنید که معادل دقیقهٔ صحیح و نامنفی باشد.",
          );
          if (valid) onChange(Math.round(next));
        }}
      />
    </label>
  );
}
