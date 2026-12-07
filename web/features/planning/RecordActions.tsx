"use client";
import { MutationDialog } from "../education/MutationDialog";
import { CatalogPicker } from "../education/CatalogPicker";
import { normalizeDigits } from "../../lib/locale";
import type { Year } from "../education/types";
import type { Definition, ClassRecord } from "./types";
export function ActiveField({
  value,
  onChange,
}: {
  value: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="planning-active">
      <input
        type="checkbox"
        checked={value}
        onChange={(e) => onChange(e.target.checked)}
      />
      فعال و قابل استفاده در ثبت‌های جدید
    </label>
  );
}
export function DefinitionAction({
  center,
  kind,
  initial,
}: {
  center: string;
  kind: Definition["kind"];
  initial?: Definition;
}) {
  const noun = kind === "equipment" ? "تجهیز" : "نوع فضا",
    value = initial ?? {
      id: "",
      revision: 0,
      kind,
      code: "",
      title: "",
      active: true,
    };
  return (
    <MutationDialog
      center={center}
      resource="resource-definitions"
      initial={value}
      title={(initial ? "ویرایش " : "تعریف ") + noun}
      trigger={initial ? "ویرایش" : "+ تعریف " + noun}
      fields={(v, set) => (
        <>
          <p className="education-form-intro">
            {kind === "equipment"
              ? "نام تجهیز را یک‌بار تعریف کنید و تعداد موجود در هر فضا را جداگانه ثبت کنید."
              : "نوع‌های فضا را برای انتخاب کلاس، کارگاه یا سایر محیط‌های آموزشی تعریف کنید."}
          </p>
          <div className="education-two">
            <label>
              نام {noun}
              <input
                required
                maxLength={300}
                value={v.title}
                onChange={(e) => set({ ...v, title: e.target.value })}
              />
            </label>
            <label>
              کد {noun}
              <input
                required
                maxLength={300}
                value={v.code}
                onChange={(e) => set({ ...v, code: e.target.value })}
              />
            </label>
          </div>
          <ActiveField
            value={v.active}
            onChange={(active) => set({ ...v, active })}
          />
        </>
      )}
    />
  );
}
export function ClassAction({
  center,
  year,
  initial,
}: {
  center: string;
  year: Year;
  initial?: ClassRecord;
}) {
  const value = initial ?? {
    id: "",
    revision: 0,
    yearId: year.id,
    trackId: "",
    trackTitle: "",
    gradeId: "",
    gradeTitle: "",
    code: "",
    title: "",
    capacity: 0,
    active: true,
  };
  return (
    <MutationDialog
      center={center}
      resource="classes"
      initial={value}
      title={initial ? "ویرایش کلاس" : "تعریف کلاس"}
      trigger={initial ? "ویرایش" : "+ تعریف کلاس"}
      validate={(v) =>
        !v.trackId || !v.gradeId
          ? "رشته و پایهٔ کلاس را انتخاب کنید."
          : v.capacity < 1 || !Number.isInteger(v.capacity)
            ? "ظرفیت را به‌صورت عدد صحیح مثبت وارد کنید."
            : ""
      }
      fields={(v, set) => (
        <>
          <p className="education-form-intro">
            {year.title} · کلاس گروه آموزشی هنرجویان است. فضای برگزاری برای هر
            ارائهٔ درس جدا انتخاب می‌شود.
          </p>
          <div className="education-two">
            <label>
              نام کلاس
              <input
                required
                maxLength={300}
                value={v.title}
                onChange={(e) => set({ ...v, title: e.target.value })}
              />
            </label>
            <label>
              کد کلاس
              <input
                required
                maxLength={300}
                value={v.code}
                onChange={(e) => set({ ...v, code: e.target.value })}
              />
            </label>
          </div>
          <CatalogPicker
            center={center}
            kind="track"
            label="رشتهٔ کلاس"
            value={v.trackId}
            disabled={!!initial}
            onChange={(item) =>
              set({ ...v, trackId: item.id, trackTitle: item.title })
            }
          />
          <CatalogPicker
            center={center}
            kind="grade"
            label="پایهٔ کلاس"
            value={v.gradeId}
            disabled={!!initial}
            onChange={(item) =>
              set({ ...v, gradeId: item.id, gradeTitle: item.title })
            }
          />
          <label>
            ظرفیت کلاس، نفر
            <input
              required
              inputMode="numeric"
              value={v.capacity || ""}
              onChange={(e) =>
                set({
                  ...v,
                  capacity: Number(normalizeDigits(e.target.value)) || 0,
                })
              }
            />
          </label>
          <ActiveField
            value={v.active}
            onChange={(active) => set({ ...v, active })}
          />
        </>
      )}
    />
  );
}
