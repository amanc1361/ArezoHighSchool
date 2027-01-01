"use client";
import { useSoftReload } from "../workspace/SoftReload";

import { useRef, useState, type FormEvent } from "react";
import { useUnsavedChanges } from "../classroom/useUnsavedChanges";
import { NavIcon } from "../workspace/NavIcon";
import { WeeklyAvailability } from "./WeeklyAvailability";
import { days, rangesIssue, sameWeeklyRanges, type AvailabilitySubmission, type AvailabilityYear, type WeeklyRange } from "./types";
import styles from "./availability.module.css";

export function AvailabilityForm({ center, initial, initialYear }: {
  center: string;
  initial: AvailabilityYear[];
  initialYear?: string;
}) {
  const softReload = useSoftReload();
  const [years, setYears] = useState(initial);
  const [yearId, setYearId] = useState(() => initial.find((item) => item.yearId === initialYear)?.yearId ?? initial[0].yearId);
  const year = years.find((item) => item.yearId === yearId) ?? years[0];
  const [ranges, setRanges] = useState(year.ranges);
  const [busy, setBusy] = useState(false);
  const [stale, setStale] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const request = useRef<string | null>(null);
  const dirty = !sameWeeklyRanges(ranges, year.ranges);
  useUnsavedChanges(dirty || busy, setError);

  function change(value: WeeklyRange[]) {
    setRanges(value);
    request.current = null;
    setError("");
    setMessage("");
  }

  function selectYear(id: string) {
    if (dirty && !window.confirm("تغییرات ذخیره‌نشدهٔ این سال کنار گذاشته شوند؟")) return;
    const next = years.find((item) => item.yearId === id);
    if (!next) return;
    setYearId(id);
    const url = new URL(window.location.href);
    url.searchParams.set("year", id);
    window.history.replaceState(null, "", url);
    setStale(false);
    change(next.ranges);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || stale || !dirty) return;
    const invalidDay = days.findIndex((_, day) => rangesIssue(ranges.filter((range) => range.day === day)));
    if (invalidDay !== -1) {
      setError("بازه‌های " + days[invalidDay] + " را بررسی کنید. پایان باید بعد از شروع باشد و بازه‌ها نباید هم‌پوشانی داشته باشند.");
      return;
    }
    setBusy(true);
    setError("");
    setMessage("");
    request.current ??= crypto.randomUUID();
    try {
      const response = await fetch("/api/centers/" + encodeURIComponent(center) + "/education/my-availability", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          requestId: request.current,
          expectedRevision: year.revision,
          value: { yearId, ranges },
        }),
      });
      if (response.status === 409) {
        setStale(true);
        setError("زمان‌های این سال در پنجرهٔ دیگری تغییر کرده‌اند. نسخهٔ تازه را بازخوانی کنید.");
        return;
      }
      if (!response.ok) {
        setError((await response.json()).message);
        return;
      }
      const saved: AvailabilitySubmission = await response.json();
      setYears((current) => current.map((item) => item.yearId === saved.yearId ? { ...item, ...saved } : item));
      setRanges(saved.ranges);
      request.current = null;
      setMessage("زمان‌های شما ثبت شد و مدیریت مدرسه می‌تواند آن‌ها را ببیند.");
    } catch {
      setError("تأیید ثبت دریافت نشد. برای پیگیری همان درخواست، دوباره دکمهٔ ثبت را بزنید.");
    } finally {
      setBusy(false);
    }
  }

  const total = ranges.reduce((sum, range) => sum + Math.max(0, range.end - range.start), 0);
  const hours = (total / 60).toLocaleString("fa", { maximumFractionDigits: 1 });
  const dayCount = new Set(ranges.map((range) => range.day)).size.toLocaleString("fa");
  return (
    <form className={styles.form} onSubmit={save}>
      <header className={styles.header}>
        <div className={styles.heading}>
          <span className={styles.icon}><NavIcon name="clock" /></span>
          <div><h2>برنامهٔ هفتگی من</h2><p>{dayCount} روز · {hours} ساعت آزاد</p></div>
        </div>
        <div className={styles.year}>
          <label htmlFor="availability-year">سال تحصیلی</label>
          <select id="availability-year" value={yearId} disabled={busy} onChange={(event) => selectYear(event.target.value)}>
            {years.map((item) => <option key={item.yearId} value={item.yearId}>{item.title}</option>)}
          </select>
        </div>
      </header>
      <fieldset className={`instructor-editor-fields ${styles.fields}`} disabled={busy || stale}>
        <legend className={styles.legend}>روزها و بازه‌های آزاد</legend>
        <WeeklyAvailability key={yearId} value={ranges} onChange={change} quickCopy />
      </fieldset>
      <footer className={styles.footer}>
        <div>
          {error && <p role="alert" className={styles.error}>{error}</p>}
          <p role="status">
            {message || (dirty ? "تغییرات هنوز ثبت نشده‌اند." : year.revision ? "در اختیار مدیریت مدرسه است." : "روز را انتخاب کنید و بازهٔ زمانی اضافه کنید.")}
          </p>
        </div>
        <div className={styles.actions}>
          {stale ? (
            <button type="button" onClick={() => softReload()}>بازخوانی نسخهٔ تازه</button>
          ) : (
            <>
              {dirty && <button type="button" className="instructor-secondary" disabled={busy} onClick={() => change(year.ranges)}>لغو تغییرات</button>}
              <button disabled={busy || !dirty}>{busy ? "در حال ثبت…" : "ثبت زمان‌های آزاد"}</button>
            </>
          )}
        </div>
      </footer>
    </form>
  );
}
