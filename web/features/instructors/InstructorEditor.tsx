"use client";
import { useSoftReload } from "../workspace/SoftReload";
import { RecordActions } from "../deletion/RecordActions";
import { DeleteButton } from "../deletion/DeleteButton";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { CatalogPicker } from "../education/CatalogPicker";
import { HoursField } from "../education/HoursField";
import type { Year, Catalog } from "../education/types";
import type { Instructor, InstructorInput } from "./types";
import { hours, rangesIssue, sameWeeklyRanges } from "./types";
import { AvailabilitySummary, WeeklyAvailability } from "./WeeklyAvailability";
import { DateExceptions } from "./DateExceptions";
import { InstructorPreferencesEditor } from "./InstructorPreferences";
const tabs = ["درس‌ها و سقف تدریس", "زمان آزاد هفتگی", "استثناهای تاریخ", "ترجیح زمانی"];
export function InstructorEditor({
  center,
  year,
  initial,
  canEdit,
}: {
  center: string;
  year: Year;
  initial: Instructor;
  canEdit: boolean;
}) {
  const softReload = useSoftReload();
  const router = useRouter(),
    [record, setRecord] = useState(initial),
    [courses, setCourses] = useState(initial.courses),
    [value, setValue] = useState<InstructorInput>({
      yearId: year.id,
      dailyMinutes: initial.dailyMinutes,
      weeklyMinutes: initial.weeklyMinutes,
      courseIds: initial.courses.map((c) => c.id),
      availability: initial.availability,
      exceptions: initial.exceptions,
    }),
    [tab, setTab] = useState(initial.submission && !sameWeeklyRanges(initial.submission.ranges, initial.availability) ? 1 : 0),
    [dirty, setDirty] = useState(false),
    [preferencesDirty, setPreferencesDirty] = useState(false),
    [busy, setBusy] = useState(false),
    [stale, setStale] = useState(false),
    [message, setMessage] = useState(""),
    [picker, setPicker] = useState(0);
  const request = useRef<string | null>(null),
    editable = canEdit && year.active;
  const submitted = initial.submission;
  const matchesSchedule = submitted && !!record.id && sameWeeklyRanges(submitted.ranges, record.availability);
  const total = value.availability.reduce(
    (n, r) => n + Math.max(0, r.end - r.start),
    0,
  );
  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (dirty || preferencesDirty) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirty, preferencesDirty]);
  function edit(patch: Partial<InstructorInput>) {
    setValue((v) => ({ ...v, ...patch }));
    setDirty(true);
    request.current = null;
    setMessage("");
  }
  function addCourse(c: Catalog) {
    if (courses.some((x) => x.id === c.id)) {
      setMessage("این درس قبلاً انتخاب شده است.");
      return;
    }
    setCourses([...courses, c]);
    edit({ courseIds: [...value.courseIds, c.id] });
    setPicker((n) => n + 1);
  }
  function issue(): [number, string] | null {
    if (!value.courseIds.length)
      return [0, "حداقل یک درس قابل‌تدریس را انتخاب کنید."];
    if (courses.some((c) => !c.active))
      return [0, "درس غیرفعال را از انتخاب‌ها بردارید و درس فعال انتخاب کنید."];
    if (
      value.dailyMinutes < 1 ||
      value.dailyMinutes > 1440 ||
      value.weeklyMinutes < value.dailyMinutes ||
      value.weeklyMinutes > 10080
    )
      return [
        0,
        "سقف روزانه و هفتگی را وارد کنید. سقف روزانه نمی‌تواند از سقف هفتگی بیشتر باشد.",
      ];
    if (!value.availability.length)
      return [1, "حداقل یک بازهٔ زمان آزاد در هفته ثبت کنید."];
    for (let day = 0; day < 7; day++)
      if (rangesIssue(value.availability.filter((r) => r.day === day)))
        return [
          1,
          "زمان پایان باید بعد از شروع باشد و بازه‌های یک روز نباید هم‌پوشانی داشته باشند.",
        ];
    const dates = new Set<string>();
    for (const e of value.exceptions) {
      if (!e.date || e.date < year.startsOn || e.date > year.endsOn)
        return [2, "تاریخ استثنا باید معتبر و در بازهٔ همین سال تحصیلی باشد."];
      if (dates.has(e.date))
        return [2, "برای هر تاریخ فقط یک استثنا ثبت کنید."];
      dates.add(e.date);
      if (rangesIssue(e.ranges))
        return [2, "بازه‌های استثنا باید مرتب و بدون هم‌پوشانی باشند."];
    }
    return null;
  }
  async function save(e: FormEvent) {
    e.preventDefault();
    if (tab === 3) return;
    const invalid = issue();
    if (invalid) {
      setTab(invalid[0]);
      setMessage(invalid[1]);
      return;
    }
    setBusy(true);
    setMessage("");
    request.current ??= crypto.randomUUID();
    try {
      const r = await fetch(
        "/api/centers/" +
          encodeURIComponent(center) +
          "/education/instructors/" +
          encodeURIComponent(initial.username),
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            requestId: request.current,
            expectedRevision: record.revision,
            value,
          }),
        },
      );
      if (!r.ok) {
        setMessage((await r.json()).message);
        setStale(r.status === 409);
        return;
      }
      const saved: Instructor = await r.json();
      setRecord(saved);
      setDirty(false);
      request.current = null;
      setMessage("مشخصات تدریس در سرور ذخیره شد.");
      router.refresh();
    } catch {
      setMessage(
        "تأیید ذخیره دریافت نشد. دوباره ذخیره را بزنید تا همان درخواست بررسی شود.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="instructor-editor">
      <form onSubmit={save} aria-label="مشخصات تدریس دبیر">
        <div className="instructor-editor-head">
          <div>
            <span className="instructor-eyebrow">{year.title}</span>
            <h2>{initial.name}</h2>
            <small>{initial.username}</small>
          </div>
          <div className="record-header-actions">
            <span
              className={
                "instructor-status " + (record.revision ? "" : "pending")
              }
            >
              {(dirty || preferencesDirty)
                ? "تغییرات ذخیره نشده"
                : record.revision
                  ? "ثبت‌شده · نسخهٔ " + record.revision.toLocaleString("fa")
                  : "نیازمند تکمیل"}
            </span>
            <RecordActions>
              {record.id && (
                <>
                  <DeleteButton
                    center={center}
                    resource="instructors"
                    recordKey={record.id}
                    redirectTo={
                      "/workspace/" +
                      encodeURIComponent(center) +
                      "/instructors"
                    }
                  />
                </>
              )}
            </RecordActions>
          </div>
        </div>
        <div
          className="instructor-editor-tabs"
          role="group"
          aria-label="بخش‌های مشخصات تدریس"
        >
          {tabs.map((title, i) => (
            <button
              type="button"
              key={title}
              aria-pressed={tab === i}
              onClick={() => setTab(i)}
            >
              <span>{(i + 1).toLocaleString("fa")}</span>
              {title}
            </button>
          ))}
        </div>
        <fieldset
          disabled={!editable || busy || stale || tab === 3}
          className="instructor-editor-fields"
          hidden={tab === 3}
        >
          <section hidden={tab !== 0}>
            <div className="instructor-section-title">
              <h3>درس‌های قابل‌تدریس</h3>
              <span>{courses.length.toLocaleString("fa")} درس</span>
            </div>
            <p className="instructor-help">
              تخصص تدریس دبیر را از درس‌های تعریف‌شدهٔ مرکز انتخاب کنید.
            </p>
            <CatalogPicker
              key={picker}
              center={center}
              kind="course"
              label="افزودن درس قابل‌تدریس"
              value=""
              onChange={addCourse}
            />
            <div className="instructor-course-list">
              {courses.map((c) => (
                <div key={c.id}>
                  <span>
                    <strong>{c.title}</strong>
                    <small>
                      {c.code}
                      {!c.active ? " · غیرفعال" : ""}
                    </small>
                  </span>
                  <button
                    type="button"
                    className="instructor-remove"
                    aria-label={"برداشتن درس " + c.title}
                    onClick={() => {
                      setCourses(courses.filter((x) => x.id !== c.id));
                      edit({
                        courseIds: value.courseIds.filter((id) => id !== c.id),
                      });
                    }}
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
            {!courses.length && (
              <p className="instructor-inline-empty">
                هنوز درسی انتخاب نشده است.
              </p>
            )}
            <div className="instructor-section-title instructor-divider">
              <h3>سقف ساعات تدریس</h3>
            </div>
            <p className="instructor-help">
              هر ساعت آموزشی این سال {year.unitMinutes.toLocaleString("fa")}{" "}
              دقیقه است. هفته از شنبه تا جمعه محاسبه می‌شود.
            </p>
            <div className="instructor-two">
              <HoursField
                label="حداکثر ساعت تدریس روزانه"
                minutes={value.dailyMinutes}
                unitMinutes={year.unitMinutes}
                onChange={(dailyMinutes) => edit({ dailyMinutes })}
              />
              <HoursField
                label="حداکثر ساعت تدریس هفتگی"
                minutes={value.weeklyMinutes}
                unitMinutes={year.unitMinutes}
                onChange={(weeklyMinutes) => edit({ weeklyMinutes })}
              />
            </div>
          </section>
          <section hidden={tab !== 1}>
            <div className="instructor-section-title">
              <h3>زمان‌های آزاد هفتگی</h3>
            </div>
            <p className="instructor-help">
              روز موردنظر را انتخاب و بازه‌های حضور را اضافه کنید. ساعت‌ها بر
              اساس منطقهٔ زمانی مرکز هستند: {initial.timezone}
            </p>
            {submitted && (
              <section className="instructor-submission">
                <div className="instructor-section-title">
                  <h3>زمان‌های اعلام‌شده توسط دبیر</h3>
                  {matchesSchedule && <span className="instructor-status">مطابق برنامه‌ریزی</span>}
                </div>
                {submitted.ranges.length ? (
                  <AvailabilitySummary value={submitted.ranges} compact />
                ) : (
                  <p>دبیر اعلام کرده فعلاً زمان آزادی برای تدریس ندارد.</p>
                )}
                {editable && submitted.ranges.length > 0 && !sameWeeklyRanges(submitted.ranges, value.availability) && (
                  <button type="button" className="instructor-secondary" onClick={() => {
                    if (!sameWeeklyRanges(value.availability, record.availability) &&
                      !window.confirm("بازه‌های ویرایش‌شده با زمان‌های اعلامی دبیر جایگزین شوند؟")) return;
                    edit({ availability: submitted.ranges });
                    setMessage("بازه‌ها به فرم اضافه شدند. برای اعمال در برنامه‌ریزی، مشخصات تدریس را ذخیره کنید.");
                  }}>
                    استفاده از زمان‌های دبیر
                  </button>
                )}
              </section>
            )}
            <WeeklyAvailability
              value={value.availability}
              onChange={(availability) => edit({ availability })}
            />
          </section>
          <section hidden={tab !== 2}>
            <div className="instructor-section-title">
              <h3>مرخصی و تغییر ساعت یک روز</h3>
              <span>{value.exceptions.length.toLocaleString("fa")} استثنا</span>
            </div>
            <DateExceptions
              value={value.exceptions}
              onChange={(exceptions) => edit({ exceptions })}
            />
          </section>
        </fieldset>
        <InstructorPreferencesEditor center={center} username={initial.username} yearId={year.id} profileId={record.id} active={tab === 3} editable={editable} onDirtyChange={setPreferencesDirty} onProfile={() => setTab(0)} />
        <footer className="instructor-save" hidden={tab === 3}>
          <p role="status" aria-live="polite">
            {message ||
              (!year.active
                ? "این سال غیرفعال است و مشخصات آن فقط قابل مشاهده است."
                : !canEdit
                  ? "این مشخصات برای شما فقط قابل مشاهده است."
                  : "تغییرات پس از ذخیره برای همین سال تحصیلی ثبت می‌شوند.")}
          </p>
          {editable &&
            (stale ? (
              <button type="button" onClick={() => softReload()}>
                بازخوانی نسخهٔ جدید
              </button>
            ) : (
              <button disabled={busy}>
                {busy ? "در حال ذخیره…" : "ذخیرهٔ مشخصات تدریس"}
              </button>
            ))}
        </footer>
      </form>
      <aside className="instructor-editor-summary">
        <span className="instructor-eyebrow">خلاصهٔ همین سال</span>
        <h3>ظرفیت و دسترس‌پذیری</h3>
        <dl>
          <div>
            <dt>درس‌های قابل‌تدریس</dt>
            <dd>{courses.length.toLocaleString("fa")}</dd>
          </div>
          <div>
            <dt>سقف روزانه</dt>
            <dd>{hours(value.dailyMinutes, year.unitMinutes)} ساعت</dd>
          </div>
          <div>
            <dt>سقف هفتگی</dt>
            <dd>{hours(value.weeklyMinutes, year.unitMinutes)} ساعت</dd>
          </div>
          <div>
            <dt>زمان آزاد هفتگی</dt>
            <dd>{hours(total, year.unitMinutes)} ساعت</dd>
          </div>
          <div>
            <dt>استثناهای تاریخ</dt>
            <dd>{value.exceptions.length.toLocaleString("fa")}</dd>
          </div>
        </dl>
        {total < value.weeklyMinutes && (
          <p className="instructor-notice">
            زمان آزاد ثبت‌شده از سقف هفتگی کمتر است. در برنامه‌ریزی، فقط
            زمان‌های آزاد قابل استفاده خواهند بود.
          </p>
        )}
        <p>
          زمان آزاد به معنی ساعت تدریس تخصیص‌یافته نیست. تخصیص کلاس در مرحلهٔ
          برنامه‌ریزی انجام می‌شود.
        </p>
      </aside>
    </div>
  );
}
