"use client";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { AnchoredPopover } from "../overlays/AnchoredPopover";
import {
  gregorian,
  persian,
  persianMonths,
  todayGregorian,
  monthGrid,
  addDays,
} from "../../lib/persian-date";
import "./persian-date.css";
export function PersianDateField({
  label,
  visibleLabel,
  value,
  onChange,
  disabled = false,
  required = true,
  min,
  max,
}: {
  label: string;
  visibleLabel?: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  required?: boolean;
  min?: string;
  max?: string;
}) {
  const id = useId(),
    anchor = useRef<HTMLButtonElement>(null),
    control = useRef<HTMLDivElement>(null),
    input = useRef<HTMLInputElement>(null),
    emitted = useRef(value),
    focusDate = useRef(""),
    [text, Text] = useState(persian(value)),
    [invalid, Invalid] = useState(false),
    [open, Open] = useState(false),
    [mode, Mode] = useState<"days" | "months" | "years">("days"),
    [view, View] = useState(() => {
      const [year, month] = persian(
        value ||
          (min && todayGregorian() < min
            ? min
            : max && todayGregorian() > max
              ? max
              : todayGregorian()),
      )
        .split("/")
        .map(Number);
      return { year, month };
    }),
    [today, Today] = useState("");
  useEffect(() => Today(todayGregorian()), []);
  useEffect(() => {
    if (value !== emitted.current) {
      Text(persian(value));
      Invalid(false);
      emitted.current = value;
    }
  }, [value]);
  const days = useMemo(
      () => monthGrid(view.year, view.month),
      [view.year, view.month],
    ),
    yearStart = Math.floor(view.year / 12) * 12;
  const allowed = (date: string) =>
    !!date && (!min || date >= min) && (!max || date <= max);
  function commit(date: string) {
    Text(persian(date));
    Invalid(false);
    emitted.current = date;
    onChange(date);
    Open(false);
    input.current?.focus({ preventScroll: true });
  }
  function change(text: string) {
    Text(text);
    const date = gregorian(text),
      valid = date && allowed(date);
    Invalid(!!text && !valid);
    emitted.current = valid ? date : "";
    onChange(emitted.current);
  }
  function show() {
    if (open) {
      Open(false);
      return;
    }
    const [year, month] = persian(value || todayGregorian())
      .split("/")
      .map(Number);
    View({ year, month });
    Mode("days");
    Open(true);
  }
  function move(delta: number) {
    if (mode === "years") {
      View((v) => ({
        ...v,
        year: Math.min(1600, Math.max(1300, v.year + delta * 12)),
      }));
      return;
    }
    if (mode === "months") {
      View((v) => ({
        ...v,
        year: Math.min(1600, Math.max(1300, v.year + delta)),
      }));
      return;
    }
    const next = view.year * 12 + view.month - 1 + delta,
      year = Math.floor(next / 12),
      month = (next % 12) + 1;
    if (year >= 1300 && year <= 1600) View({ year, month });
  }
  useEffect(() => {
    if (!open || !focusDate.current) return;
    const date = focusDate.current;
    const frame = requestAnimationFrame(() =>
      document
        .querySelector<HTMLButtonElement>(
          `[data-calendar-owner="${id}"] [data-date="${date}"]`,
        )
        ?.focus(),
    );
    focusDate.current = "";
    return () => cancelAnimationFrame(frame);
  }, [view, open, id]);
  function keyboard(
    event: React.KeyboardEvent<HTMLButtonElement>,
    date: string,
  ) {
    let next = "";
    switch (event.key) {
      case "ArrowLeft":
        next = addDays(date, 1);
        break;
      case "ArrowRight":
        next = addDays(date, -1);
        break;
      case "ArrowUp":
        next = addDays(date, -7);
        break;
      case "ArrowDown":
        next = addDays(date, 7);
        break;
      case "Home":
        next = addDays(
          date,
          -((new Date(date + "T12:00:00Z").getUTCDay() + 1) % 7),
        );
        break;
      case "End":
        next = addDays(
          date,
          6 - ((new Date(date + "T12:00:00Z").getUTCDay() + 1) % 7),
        );
        break;
      case "PageUp":
        event.preventDefault();
        move(-1);
        return;
      case "PageDown":
        event.preventDefault();
        move(1);
        return;
      default:
        return;
    }
    event.preventDefault();
    if (!allowed(next)) return;
    const [year, month] = persian(next).split("/").map(Number);
    if (year !== view.year || month !== view.month) {
      focusDate.current = next;
      View({ year, month });
    } else
      event.currentTarget
        .closest(".ui-popover")
        ?.querySelector<HTMLButtonElement>(`[data-date="${next}"]`)
        ?.focus();
  }
  return (
    <div className="persian-date-field" data-ui="persian-date">
      <label htmlFor={id}>{visibleLabel ?? label}</label>
      <div
        ref={control}
        className="persian-date-control"
        data-invalid={invalid}
      >
        <input
          ref={input}
          id={id}
          aria-label={label}
          type="text"
          inputMode="numeric"
          dir="ltr"
          autoComplete="off"
          placeholder="۱۴۰۵/۰۱/۰۱"
          value={text}
          disabled={disabled}
          required={required}
          aria-invalid={invalid}
          aria-describedby={invalid ? id + "-error" : undefined}
          onChange={(event) => change(event.target.value)}
          onBlur={() => {
            if (value && !invalid) Text(persian(value));
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown") {
              event.preventDefault();
              show();
            }
          }}
        />
        <button
          ref={anchor}
          type="button"
          className="persian-date-toggle"
          aria-label={"بازکردن تقویم " + label}
          aria-expanded={open}
          disabled={disabled}
          onClick={show}
        >
          <svg
            width="19"
            height="19"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
            aria-hidden
          >
            <rect x="3" y="5" width="18" height="16" rx="3" />
            <path d="M7 2v6m10-6v6M3 11h18M7 15h2m4 0h2m-8 3h2" />
          </svg>
        </button>
      </div>
      {invalid && (
        <small id={id + "-error"} role="alert">
          {min || max
            ? "تاریخ معتبر را در محدودهٔ مجاز انتخاب کنید."
            : "تاریخ شمسی معتبر را با قالب سال/ماه/روز وارد کنید."}
        </small>
      )}
      <AnchoredPopover
        open={open}
        anchor={control}
        returnFocus={anchor}
        onClose={() => Open(false)}
        label={"تقویم " + label}
        className="persian-calendar"
        focusSelector={
          mode === "days"
            ? '[data-selected="true"], [data-today="true"], .persian-calendar-day:not(:disabled)'
            : undefined
        }
      >
        <div data-calendar-owner={id} className="persian-calendar-content">
          <header className="persian-calendar-header">
            <button
              type="button"
              aria-label={mode === "days" ? "ماه قبل" : "سال‌های قبل"}
              onClick={() => move(-1)}
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                aria-hidden
              >
                <path d="m9 6 6 6-6 6" />
              </svg>
            </button>
            <div aria-live="polite">
              <button
                type="button"
                aria-label="انتخاب ماه"
                onClick={() => Mode(mode === "months" ? "days" : "months")}
              >
                {persianMonths[view.month - 1]}
              </button>
              <button
                type="button"
                aria-label="انتخاب سال"
                onClick={() => Mode(mode === "years" ? "days" : "years")}
              >
                {view.year.toLocaleString("fa", { useGrouping: false })}
              </button>
            </div>
            <button
              type="button"
              aria-label={mode === "days" ? "ماه بعد" : "سال‌های بعد"}
              onClick={() => move(1)}
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                aria-hidden
              >
                <path d="m15 6-6 6 6 6" />
              </svg>
            </button>
          </header>
          {mode === "days" ? (
            <>
              <div className="persian-calendar-weekdays" aria-hidden>
                {["ش", "ی", "د", "س", "چ", "پ", "ج"].map((day, index) => (
                  <span key={index}>{day}</span>
                ))}
              </div>
              <div
                className="persian-calendar-days"
                role="group"
                aria-label={persianMonths[view.month - 1] + " " + view.year}
              >
                {days.map((day) => (
                  <button
                    type="button"
                    className="persian-calendar-day"
                    key={day.date}
                    data-date={day.date}
                    data-selected={day.date === value}
                    data-today={day.date === today}
                    data-muted={!day.inMonth}
                    disabled={
                      !allowed(day.date) || day.year < 1300 || day.year > 1600
                    }
                    aria-label={
                      day.day +
                      " " +
                      persianMonths[day.month - 1] +
                      " " +
                      day.year
                    }
                    aria-pressed={day.date === value}
                    onKeyDown={(event) => keyboard(event, day.date)}
                    onClick={() => commit(day.date)}
                  >
                    {day.day.toLocaleString("fa")}
                  </button>
                ))}
              </div>
            </>
          ) : mode === "months" ? (
            <div className="persian-calendar-months">
              {persianMonths.map((month, index) => (
                <button
                  type="button"
                  key={month}
                  aria-pressed={view.month === index + 1}
                  onClick={() => {
                    View({ ...view, month: index + 1 });
                    Mode("days");
                  }}
                >
                  {month}
                </button>
              ))}
            </div>
          ) : (
            <div className="persian-calendar-months">
              {Array.from({ length: 12 }, (_, i) => yearStart + i).map(
                (year) => (
                  <button
                    type="button"
                    key={year}
                    disabled={year < 1300 || year > 1600}
                    aria-pressed={year === view.year}
                    onClick={() => {
                      View({ ...view, year });
                      Mode("months");
                    }}
                  >
                    {year.toLocaleString("fa", { useGrouping: false })}
                  </button>
                ),
              )}
            </div>
          )}
          <footer className="persian-calendar-footer">
            <button
              type="button"
              disabled={!allowed(today)}
              onClick={() => commit(today)}
            >
              امروز
            </button>
            <button
              type="button"
              onClick={() => {
                Text("");
                Invalid(false);
                emitted.current = "";
                onChange("");
                Open(false);
                input.current?.focus();
              }}
            >
              پاک‌کردن
            </button>
            <span>تقویم هجری شمسی</span>
          </footer>
        </div>
      </AnchoredPopover>
    </div>
  );
}
