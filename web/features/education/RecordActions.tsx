"use client";
import { HoursField } from "./HoursField";
import { MutationDialog } from "./MutationDialog";
import { CatalogPicker } from "./CatalogPicker";
import { PersianDateField } from "../../components/forms/PersianDateField";
import { normalizeDigits } from "../../lib/locale";
import type { Catalog, Kind, Year, Curriculum } from "./types";
const singular = { course: "درس", track: "رشته", grade: "پایه", topic: "مبحث" };
function State({
  active,
  onChange,
}: {
  active: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="education-toggle">
      <input
        type="checkbox"
        checked={active}
        onChange={(e) => onChange(e.target.checked)}
      />
      فعال و قابل استفاده در ثبت‌های جدید
    </label>
  );
}
export function CatalogAction({
  center,
  kind,
  initial,
}: {
  center: string;
  kind: Kind;
  initial?: Catalog;
}) {
  const value = initial ?? {
    id: "",
    kind,
    code: "",
    title: "",
    parentId: "",
    parentTitle: "",
    revision: 0,
    active: true,
    branch: "general" as const,
    courseType: "annual" as const,
    trackId: "",
    modules: [] as string[],
  };
  return (
    <MutationDialog
      center={center}
      resource="catalog"
      initial={value}
      title={(initial ? "ویرایش " : "تعریف ") + singular[kind]}
      trigger={initial ? "ویرایش" : "+ تعریف " + singular[kind]}
      validate={(v) =>
        kind === "course" && !v.trackId
          ? "ابتدا رشتهٔ تحصیلی را انتخاب کنید."
          : ""
      }
      fields={(v, set) => (
        <>
          <div className="education-form-intro">
            {kind === "course"
              ? "ابتدا رشته را انتخاب کنید، سپس درس و نوع ارزشیابی آن را تعریف کنید."
              : "تعریف‌های آموزشی مرکز را از این قسمت مدیریت کنید."}
          </div>
          {kind === "track" && (
            <label>
              شاخهٔ تحصیلی
              <select
                value={v.branch}
                onChange={(e) =>
                  set({ ...v, branch: e.target.value as Catalog["branch"] })
                }
              >
                <option value="general">عمومی / نظری</option>
                <option value="technical">فنی و حرفه‌ای</option>
              </select>
            </label>
          )}
          {kind === "course" && (
            <CatalogPicker
              center={center}
              kind="track"
              label="رشتهٔ تحصیلی"
              value={v.trackId}
              onChange={(entry) =>
                set({
                  ...v,
                  trackId: entry.id,
                  branch: entry.branch,
                  courseType: "annual",
                  modules: [],
                })
              }
            />
          )}
          <div className="education-two">
            <label>
              نام {singular[kind]}
              <input
                required
                maxLength={300}
                value={v.title}
                onChange={(e) => set({ ...v, title: e.target.value })}
              />
            </label>
            <label>
              کد {singular[kind]}
              <input
                required
                maxLength={300}
                value={v.code}
                onChange={(e) =>
                  set({ ...v, code: normalizeDigits(e.target.value) })
                }
              />
            </label>
          </div>
          {kind === "course" && (
            <>
              <label>
                نوع درس
                <select
                  value={v.courseType}
                  onChange={(e) =>
                    set({
                      ...v,
                      courseType: e.target.value as Catalog["courseType"],
                      modules:
                        e.target.value === "modular"
                          ? Array.from(
                              { length: 5 },
                              (_, i) =>
                                "پودمان " + (i + 1).toLocaleString("fa"),
                            )
                          : [],
                    })
                  }
                >
                  <option value="annual">سالی‌واحدی</option>
                  {v.branch === "technical" && (
                    <option value="modular">پودمانی — ۵ پودمان</option>
                  )}
                </select>
              </label>
              {v.courseType === "modular" && (
                <section className="education-modules">
                  <h3>پودمان‌های درس</h3>
                  <p>این درس پنج پودمان دارد. عنوان هر پودمان را وارد کنید.</p>
                  {v.modules.map((name, i) => (
                    <label key={i}>
                      {"عنوان پودمان " + (i + 1).toLocaleString("fa")}
                      <input
                        required
                        maxLength={300}
                        value={name}
                        onChange={(e) =>
                          set({
                            ...v,
                            modules: v.modules.map((m, j) =>
                              i === j ? e.target.value : m,
                            ),
                          })
                        }
                      />
                    </label>
                  ))}
                </section>
              )}
            </>
          )}
          <State
            active={v.active}
            onChange={(active) => set({ ...v, active })}
          />
        </>
      )}
    />
  );
}
export function YearAction({
  center,
  initial,
}: {
  center: string;
  initial?: Year;
}) {
  const value = initial ?? {
    id: "",
    title: "",
    startsOn: "",
    endsOn: "",
    unitMinutes: 60,
    active: true,
    revision: 0,
    periods: [],
  };
  return (
    <MutationDialog
      center={center}
      resource="years"
      initial={value}
      title={initial ? "ویرایش سال تحصیلی" : "تعریف سال تحصیلی"}
      trigger={initial ? "ویرایش" : "+ تعریف سال تحصیلی"}
      validate={(v) =>
        !v.startsOn ||
        !v.endsOn ||
        v.periods.some((p) => !p.startsOn || !p.endsOn)
          ? "تاریخ‌های معتبر سال و دوره‌ها را وارد کنید."
          : ""
      }
      fields={(v, set) => (
        <>
          <div className="education-form-intro">
            بازهٔ سال، دوره‌ها و معادل ساعت آموزشی را مشخص کنید. پس از ثبت
            برنامهٔ درسی، معادل ساعت قابل تغییر نیست.
          </div>
          <label>
            عنوان سال تحصیلی
            <input
              required
              maxLength={300}
              placeholder="مثلاً ۱۴۰۵–۱۴۰۶"
              value={v.title}
              onChange={(e) => set({ ...v, title: e.target.value })}
            />
          </label>
          <div className="education-two">
            <PersianDateField
              label="آغاز سال تحصیلی"
              value={v.startsOn}
              onChange={(startsOn) => set({ ...v, startsOn })}
            />
            <PersianDateField
              label="پایان سال تحصیلی"
              value={v.endsOn}
              onChange={(endsOn) => set({ ...v, endsOn })}
            />
          </div>
          <label>
            هر ساعت آموزشی، چند دقیقه است؟
            <input
              required
              inputMode="numeric"
              value={v.unitMinutes || ""}
              onChange={(e) =>
                set({
                  ...v,
                  unitMinutes: Number(normalizeDigits(e.target.value)) || 0,
                })
              }
            />
          </label>
          <section className="education-periods">
            <div className="education-section-title">
              <h3>دوره‌های این سال</h3>
              <span>{v.periods.length.toLocaleString("fa")} دوره</span>
            </div>
            <p>
              برای هر نیم‌سال یا دوره، عنوان و بازهٔ مستقل داخل سال تعیین کنید.
            </p>
            {v.periods.map((p, i) => (
              <div className="education-period" key={p.id || i}>
                <label>
                  عنوان دوره
                  <input
                    required
                    value={p.title}
                    onChange={(e) =>
                      set({
                        ...v,
                        periods: v.periods.map((x, j) =>
                          i === j ? { ...x, title: e.target.value } : x,
                        ),
                      })
                    }
                  />
                </label>
                <div className="education-two">
                  <PersianDateField
                    label={"آغاز دورهٔ " + (i + 1).toLocaleString("fa")}
                    value={p.startsOn}
                    onChange={(startsOn) =>
                      set({
                        ...v,
                        periods: v.periods.map((x, j) =>
                          i === j ? { ...x, startsOn } : x,
                        ),
                      })
                    }
                  />
                  <PersianDateField
                    label={"پایان دورهٔ " + (i + 1).toLocaleString("fa")}
                    value={p.endsOn}
                    onChange={(endsOn) =>
                      set({
                        ...v,
                        periods: v.periods.map((x, j) =>
                          i === j ? { ...x, endsOn } : x,
                        ),
                      })
                    }
                  />
                </div>
                {!p.id && (
                  <button
                    type="button"
                    className="education-edit"
                    onClick={() =>
                      set({
                        ...v,
                        periods: v.periods.filter((_, j) => i !== j),
                      })
                    }
                  >
                    حذف دورهٔ ثبت‌نشده
                  </button>
                )}
              </div>
            ))}
            {v.periods.length < 12 && (
              <button
                type="button"
                className="education-secondary"
                onClick={() =>
                  set({
                    ...v,
                    periods: [
                      ...v.periods,
                      {
                        id: "",
                        title: "",
                        startsOn: v.startsOn,
                        endsOn: v.endsOn,
                      },
                    ],
                  })
                }
              >
                + افزودن دوره
              </button>
            )}
          </section>
          <State
            active={v.active}
            onChange={(active) => set({ ...v, active })}
          />
        </>
      )}
    />
  );
}
export function CurriculumAction({
  center,
  year,
  initial,
}: {
  center: string;
  year: Year;
  initial?: Curriculum;
}) {
  const value = initial ?? {
    id: "",
    courseTitle: "",
    trackTitle: "",
    gradeTitle: "",
    yearId: year.id,
    courseId: "",
    trackId: "",
    gradeId: "",
    theoryMinutes: 0,
    practicalMinutes: 0,
    sessionMinutes: [year.unitMinutes],
    requirements: "",
    active: true,
    revision: 0,
  };
  return (
    <MutationDialog
      center={center}
      resource="curriculum"
      initial={value}
      title={initial ? "ویرایش برنامهٔ درس" : "افزودن درس به برنامهٔ سال"}
      trigger={initial ? "ویرایش" : "+ افزودن درس به برنامه"}
      validate={(v) =>
        !v.courseId || !v.trackId || !v.gradeId
          ? "درس، رشته و پایه را انتخاب کنید."
          : ""
      }
      fields={(v, set) => (
        <>
          <div className="education-form-intro">
            {year.title} · هر ساعت آموزشی{" "}
            {year.unitMinutes.toLocaleString("fa")} دقیقه است. ساعات مصوب این
            برنامه برای همین سال نگهداری می‌شوند.
          </div>
          <CatalogPicker
            center={center}
            kind="course"
            label="درس برنامه"
            value={v.courseId}
            disabled={!!initial}
            onChange={(entry) => set({ ...v, courseId: entry.id })}
          />
          <div className="education-two">
            <CatalogPicker
              center={center}
              kind="track"
              label="رشتهٔ برنامه"
              value={v.trackId}
              disabled={!!initial}
              onChange={(entry) => set({ ...v, trackId: entry.id })}
            />
            <CatalogPicker
              center={center}
              kind="grade"
              label="پایهٔ برنامه"
              value={v.gradeId}
              disabled={!!initial}
              onChange={(entry) => set({ ...v, gradeId: entry.id })}
            />
          </div>
          <div className="education-two">
            <HoursField
              label="ساعات مصوب نظری"
              minutes={v.theoryMinutes}
              unitMinutes={year.unitMinutes}
              onChange={(theoryMinutes) => set({ ...v, theoryMinutes })}
            />
            <HoursField
              label="ساعات مصوب عملی"
              minutes={v.practicalMinutes}
              unitMinutes={year.unitMinutes}
              onChange={(practicalMinutes) => set({ ...v, practicalMinutes })}
            />
          </div>
          <p className="education-total">
            مجموع مصوب:{" "}
            {(
              (v.theoryMinutes + v.practicalMinutes) /
              year.unitMinutes
            ).toLocaleString("fa")}{" "}
            ساعت آموزشی ·{" "}
            {(v.theoryMinutes + v.practicalMinutes).toLocaleString("fa")} دقیقه
          </p>
          <label>
            طول‌های مجاز جلسه، به دقیقه
            <input
              required
              dir="ltr"
              defaultValue={v.sessionMinutes.join(", ")}
              placeholder="60, 90, 180"
              onChange={(e) =>
                set({
                  ...v,
                  sessionMinutes: normalizeDigits(e.target.value)
                    .split(/[,،]/)
                    .map((s) => Number(s.trim())),
                })
              }
            />
          </label>
          <small>
            عددها را با ویرگول جدا کنید. این اطلاعات مبنای برنامه‌ریزی تقویم
            خواهد بود.
          </small>
          <label>
            فضا و تجهیزات موردنیاز
            <textarea
              rows={3}
              maxLength={2000}
              value={v.requirements}
              onChange={(e) => set({ ...v, requirements: e.target.value })}
              placeholder="مثلاً کارگاه طراحی، میز نور و سه‌پایه"
            />
          </label>
          <State
            active={v.active}
            onChange={(active) => set({ ...v, active })}
          />
        </>
      )}
    />
  );
}
