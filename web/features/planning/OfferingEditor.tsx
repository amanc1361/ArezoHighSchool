"use client";
import { useSoftReload } from "../workspace/SoftReload";
import { RecordActions } from "../deletion/RecordActions";
import { DeleteButton } from "../deletion/DeleteButton";
import { useState, type FormEvent } from "react";
import { AsyncRecordPicker } from "../../components/forms/AsyncRecordPicker";
import { CatalogPicker } from "../education/CatalogPicker";
import { HoursField } from "../education/HoursField";
import type { Year } from "../education/types";
import { normalizeDigits } from "../../lib/locale";
import { ActiveField } from "./RecordActions";
import { StockEditor } from "./StockEditor";
import { SpaceChooser } from "./SpaceChooser";
import { useRecordSave } from "./useRecordSave";
import type { Offering, ClassRecord, Definition, Option } from "./types";
const steps = [
  "کلاس، درس و دبیران",
  "ساعات و منابع موردنیاز",
  "فضای پیشنهادی و بازبینی",
];
export function OfferingEditor({
  center,
  year,
  initial,
  canEdit,
}: {
  center: string;
  year: Year;
  initial?: Offering;
  canEdit: boolean;
}) {
  const softReload = useSoftReload();
  const empty: Offering = {
    id: "",
    revision: 0,
    yearId: year.id,
    periodId: "",
    periodTitle: "",
    classId: "",
    classTitle: "",
    courseId: "",
    courseTitle: "",
    title: "",
    capacity: 0,
    theoryMinutes: 0,
    practicalMinutes: 0,
    sessionMinutes: [year.unitMinutes],
    spaceKindId: "",
    spaceKindTitle: "",
    spaceId: "",
    spaceTitle: "",
    instructors: [],
    equipment: [],
    active: true,
    blockers: [],
  };
  const {
      record: v,
      edit,
      dirty,
      busy,
      stale,
      message,
      setMessage,
      save,
    } = useRecordSave<Offering>({
      center,
      resource: "offerings",
      initial: initial ?? empty,
      back: "/workspace/" + encodeURIComponent(center) + "/teaching",
    }),
    [step, setStep] = useState(0),
    [chosenClass, setChosenClass] = useState<ClassRecord | null>(null),
    editable = canEdit && year.active;
  const api = "/api/centers/" + encodeURIComponent(center) + "/education/",
    unit = year.unitMinutes,
    total = v.theoryMinutes + v.practicalMinutes;
  function needs(patch: Partial<Offering>) {
    edit({ ...patch, spaceId: "", spaceTitle: "" });
  }
  function validate(): [number, string] | null {
    if (
      !v.title.trim() ||
      !v.periodId ||
      !v.classId ||
      !v.courseId ||
      !v.instructors.length
    )
      return [0, "عنوان، دوره، کلاس، درس و حداقل یک دبیر را انتخاب کنید."];
    if (
      !Number.isInteger(v.capacity) ||
      v.capacity < 1 ||
      total < 1 ||
      !v.spaceKindId ||
      v.sessionMinutes.length === 0 ||
      v.sessionMinutes.some((n) => !Number.isInteger(n) || n < 1 || n > 1440) ||
      new Set(v.sessionMinutes).size !== v.sessionMinutes.length ||
      v.equipment.some((x) => !Number.isInteger(x.quantity) || x.quantity < 1)
    )
      return [
        1,
        "ظرفیت، ساعات مصوب، طول جلسه، نوع فضا و تعداد تجهیزات را بررسی کنید.",
      ];
    if (!v.spaceId) return [2, "پس از بررسی موانع، یک فضای مناسب انتخاب کنید."];
    return null;
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const issue = validate();
    if (issue) {
      setStep(issue[0]);
      setMessage(issue[1]);
      return;
    }
    const bad =
      e.currentTarget.querySelector<HTMLInputElement>("input:invalid");
    if (bad) {
      const panels = Array.from(
        e.currentTarget.querySelectorAll(".planning-fields > section"),
      );
      const index = panels.findIndex((panel) => panel.contains(bad));
      setStep(Math.max(0, index));
      setMessage(bad.validationMessage);
      setTimeout(() => bad.reportValidity(), 0);
      return;
    }
    await save();
  }
  return (
    <div className="planning-editor">
      <form noValidate aria-label="مشخصات ارائهٔ درس" onSubmit={submit}>
        <div className="planning-form-heading">
          <div>
            <span className="planning-eyebrow">{year.title}</span>
            <h2>{v.title || "ارائهٔ درس جدید"}</h2>
          </div>
          <div className="record-header-actions">
            <span className="planning-status">
              {dirty
                ? "تغییرات ذخیره نشده"
                : v.id
                  ? "نسخهٔ " + v.revision.toLocaleString("fa")
                  : "تعریف جدید"}
            </span>
            <RecordActions>
              {v.id && (
                <>
                  <DeleteButton
                    center={center}
                    resource="offerings"
                    recordKey={v.id}
                    redirectTo={
                      "/workspace/" + encodeURIComponent(center) + "/teaching"
                    }
                  />
                </>
              )}
            </RecordActions>
          </div>
        </div>
        <div
          className="planning-steps"
          role="group"
          aria-label="مراحل تعریف ارائه"
        >
          {steps.map((label, i) => (
            <button
              type="button"
              key={label}
              aria-pressed={step === i}
              onClick={() => setStep(i)}
            >
              <span>{(i + 1).toLocaleString("fa")}</span>
              {label}
            </button>
          ))}
        </div>
        <fieldset
          disabled={busy || stale || !editable}
          className="planning-fields"
        >
          <section hidden={step !== 0}>
            <h3>مشخصات آموزشی</h3>
            <label>
              عنوان ارائه
              <input
                required
                maxLength={300}
                value={v.title}
                onChange={(e) => edit({ title: e.target.value })}
                placeholder="عنوانی روشن برای این درس و کلاس"
              />
            </label>
            <AsyncRecordPicker<Option>
              endpoint={api + "planning-options?kind=period&yearId=" + year.id}
              label="دورهٔ ارائه"
              value={v.periodId}
              selectedTitle={v.periodTitle}
              disabled={!!initial}
              onChange={(item) =>
                edit({ periodId: item.id, periodTitle: item.title })
              }
            />
            <AsyncRecordPicker<ClassRecord>
              endpoint={api + "classes?yearId=" + year.id}
              label="کلاس ارائه"
              value={v.classId}
              selectedTitle={v.classTitle}
              disabled={!!initial}
              onChange={(item) => {
                setChosenClass(item);
                needs({
                  classId: item.id,
                  classTitle: item.title,
                  capacity: item.capacity,
                  courseId: "",
                  courseTitle: "",
                  instructors: [],
                });
              }}
            />
            <CatalogPicker
              center={center}
              kind="course"
              label="درس ارائه"
              value={v.courseId}
              disabled={!!initial || !v.classId}
              onChange={(item) => {
                if (chosenClass && item.trackId !== chosenClass.trackId) {
                  setMessage("درس انتخاب‌شده به رشتهٔ این کلاس تعلق ندارد.");
                  return;
                }
                needs({
                  courseId: item.id,
                  courseTitle: item.title,
                  instructors: [],
                  title: v.title || item.title + " — " + v.classTitle,
                });
              }}
            />
            <div className="planning-section-heading planning-divider">
              <h3>دبیران این ارائه</h3>
              <span>{v.instructors.length.toLocaleString("fa")} دبیر</span>
            </div>
            <p className="planning-help">
              فقط دبیران فعال دارای پروندهٔ همین سال و مجاز به تدریس این درس
              نمایش داده می‌شوند. برای کارگاه مشترک، چند دبیر انتخاب کنید.
            </p>
            <AsyncRecordPicker<Option>
              endpoint={
                api +
                "planning-options?kind=instructor&yearId=" +
                year.id +
                "&courseId=" +
                v.courseId
              }
              label="افزودن دبیر ارائه"
              value=""
              disabled={!v.courseId}
              onChange={(item) => {
                if (!v.instructors.some((i) => i.id === item.id))
                  edit({ instructors: [...v.instructors, item] });
              }}
            />
            <div className="planning-chip-list">
              {v.instructors.map((i) => (
                <div key={i.id}>
                  <span>
                    {i.title}
                    <small>{i.detail}</small>
                  </span>
                  <button
                    type="button"
                    className="planning-remove"
                    aria-label={"برداشتن دبیر " + i.title}
                    onClick={() =>
                      edit({
                        instructors: v.instructors.filter((x) => x.id !== i.id),
                      })
                    }
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          </section>
          <section hidden={step !== 1}>
            <h3>ظرفیت و ساعات مصوب</h3>
            <p className="planning-help">
              هر ساعت آموزشی این سال {unit.toLocaleString("fa")} دقیقه است.
              ساعات درس برای یک ارائه محاسبه می‌شوند و با تعداد دبیران ضرب
              نمی‌شوند.
            </p>
            <label>
              ظرفیت ارائه، نفر
              <input
                required
                inputMode="numeric"
                value={v.capacity || ""}
                onChange={(e) =>
                  needs({
                    capacity: Number(normalizeDigits(e.target.value)) || 0,
                  })
                }
              />
              {chosenClass && (
                <small>
                  حداکثر ظرفیت کلاس: {chosenClass.capacity.toLocaleString("fa")}{" "}
                  نفر
                </small>
              )}
            </label>
            <div className="planning-two">
              <HoursField
                label="ساعات مصوب نظری"
                minutes={v.theoryMinutes}
                unitMinutes={unit}
                onChange={(theoryMinutes) => edit({ theoryMinutes })}
              />
              <HoursField
                label="ساعات مصوب عملی"
                minutes={v.practicalMinutes}
                unitMinutes={unit}
                onChange={(practicalMinutes) => edit({ practicalMinutes })}
              />
            </div>
            <p className="planning-total">
              مجموع مصوب: {(total / unit).toLocaleString("fa")} ساعت آموزشی ·{" "}
              {total.toLocaleString("fa")} دقیقه
            </p>
            <label>
              طول‌های مجاز جلسه، دقیقه
              <input
                required
                dir="ltr"
                aria-label="طول‌های مجاز جلسه، دقیقه"
                defaultValue={v.sessionMinutes.join(", ")}
                placeholder="45, 90, 180"
                onChange={(e) =>
                  edit({
                    sessionMinutes: normalizeDigits(e.target.value)
                      .split(/[,،]/)
                      .map((s) => Number(s.trim())),
                  })
                }
              />
              <small>عددها را با ویرگول جدا کنید.</small>
            </label>
            <div className="planning-divider">
              <AsyncRecordPicker<Definition>
                endpoint={api + "resource-definitions?kind=space-type"}
                label="نوع فضای موردنیاز"
                value={v.spaceKindId}
                selectedTitle={v.spaceKindTitle}
                onChange={(item) =>
                  needs({ spaceKindId: item.id, spaceKindTitle: item.title })
                }
              />
            </div>
            <h3>تجهیزات موردنیاز</h3>
            <StockEditor
              center={center}
              label="افزودن تجهیز موردنیاز"
              value={v.equipment}
              onChange={(equipment) => needs({ equipment })}
            />
          </section>
          <section hidden={step !== 2}>
            {step === 2 && (
              <SpaceChooser
                center={center}
                need={{
                  kindId: v.spaceKindId,
                  capacity: v.capacity,
                  equipment: v.equipment,
                }}
                selected={v.spaceId}
                onChange={(space) =>
                  edit({ spaceId: space.spaceId, spaceTitle: space.title })
                }
              />
            )}
            <div className="planning-divider">
              <ActiveField
                value={v.active}
                onChange={(active) => edit({ active })}
              />
            </div>
            {v.blockers.length > 0 && (
              <div className="planning-notice">
                <strong>تغییر در مراجع ارائه</strong>
                <ul>
                  {v.blockers.map((b, i) => (
                    <li key={i}>{b}</li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        </fieldset>
        <footer className="planning-save">
          <p role="status">
            {message ||
              (!editable
                ? "این ارائه برای شما فقط قابل مشاهده است."
                : "پیش از ذخیره، مشخصات، دبیران و فضای پیشنهادی را بررسی کنید.")}
          </p>
          {editable &&
            (stale ? (
              <button type="button" onClick={() => softReload()}>
                بازخوانی اطلاعات
              </button>
            ) : (
              <button disabled={busy}>
                {busy ? "در حال ذخیره…" : "ذخیرهٔ ارائهٔ درس"}
              </button>
            ))}
        </footer>
      </form>
      <aside className="planning-summary">
        <span className="planning-eyebrow">خلاصهٔ ارائه</span>
        <h3>{v.courseTitle || "درس انتخاب نشده"}</h3>
        <dl>
          <div>
            <dt>کلاس</dt>
            <dd>{v.classTitle || "—"}</dd>
          </div>
          <div>
            <dt>دوره</dt>
            <dd>{v.periodTitle || "—"}</dd>
          </div>
          <div>
            <dt>ظرفیت</dt>
            <dd>{v.capacity.toLocaleString("fa")} نفر</dd>
          </div>
          <div>
            <dt>دبیران</dt>
            <dd>{v.instructors.length.toLocaleString("fa")} نفر</dd>
          </div>
          <div>
            <dt>مجموع مصوب</dt>
            <dd>{(total / unit).toLocaleString("fa")} ساعت</dd>
          </div>
          <div>
            <dt>نوع فضا</dt>
            <dd>{v.spaceKindTitle || "—"}</dd>
          </div>
          <div>
            <dt>فضای پیشنهادی</dt>
            <dd>{v.spaceTitle || "انتخاب نشده"}</dd>
          </div>
        </dl>
        <p>
          فضای پیشنهادی هنوز رزرو زمانی ندارد. در زمان تنظیم جلسات، زمان آزاد
          دبیران و تداخل‌های فضا و کلاس نیز بررسی می‌شوند.
        </p>
      </aside>
    </div>
  );
}
