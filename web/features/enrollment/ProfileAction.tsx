"use client";
import { RecordDialog } from "../../components/forms/RecordDialog";
import { AsyncRecordPicker } from "../../components/forms/AsyncRecordPicker";
import { PersianDateField } from "../../components/forms/PersianDateField";
import type { Profile, Year, Choice } from "./types";
export function ProfileAction({
  center,
  year,
  initial,
}: {
  center: string;
  year: Year;
  initial?: Profile;
}) {
  const api = "/api/centers/" + encodeURIComponent(center) + "/enrollment";
  const value: Profile = initial ?? {
    id: "",
    yearId: year.id,
    username: "",
    name: "",
    trackId: "",
    trackTitle: "",
    gradeId: "",
    gradeTitle: "",
    startsOn: year.startsOn,
    endsOn: year.endsOn,
    note: "",
    revision: 0,
    classes: [],
    units: [],
  };
  return (
    <RecordDialog
      center={center}
      resource="enrollments"
      initial={value}
      endpoint={api + (initial ? "/" + initial.id : "")}
      title={initial ? "ویرایش ثبت‌نام سالانه" : "ثبت‌نام هنرجو در سال تحصیلی"}
      trigger={initial ? "ویرایش ثبت‌نام" : "+ ثبت‌نام هنرجو"}
      validate={(v) =>
        !v.username || !v.trackId || !v.gradeId || !v.startsOn || !v.endsOn
          ? "هنرجو، رشته، پایه و بازهٔ ثبت‌نام را کامل کنید."
          : ""
      }
      fields={(v, set) => (
        <>
          <p className="education-form-intro">
            {year.title} · حساب هنرجو مشترک است؛ برای هر سال یک پروندهٔ مستقل
            ساخته می‌شود.
          </p>
          {initial ? (
            <div className="enrollment-person">
              <strong>{v.name}</strong>
              <bdi>{v.username}</bdi>
            </div>
          ) : (
            <AsyncRecordPicker<Choice>
              endpoint={api + "/options?kind=students"}
              label="هنرجو"
              value={v.username}
              selectedTitle={v.name}
              onChange={(student) =>
                set({ ...v, username: student.id, name: student.title })
              }
            />
          )}
          <div className="education-two">
            <AsyncRecordPicker<Choice>
              endpoint={api + "/options?kind=tracks"}
              label="رشتهٔ تحصیلی"
              value={v.trackId}
              selectedTitle={v.trackTitle}
              onChange={(item) =>
                set({ ...v, trackId: item.id, trackTitle: item.title })
              }
            />
            <AsyncRecordPicker<Choice>
              endpoint={api + "/options?kind=grades"}
              label="پایهٔ تحصیلی"
              value={v.gradeId}
              selectedTitle={v.gradeTitle}
              onChange={(item) =>
                set({ ...v, gradeId: item.id, gradeTitle: item.title })
              }
            />
          </div>
          <div className="education-two">
            <PersianDateField
              label="آغاز ثبت‌نام"
              value={v.startsOn}
              onChange={(startsOn) => set({ ...v, startsOn })}
            />
            <PersianDateField
              label="پایان ثبت‌نام"
              value={v.endsOn}
              onChange={(endsOn) => set({ ...v, endsOn })}
            />
          </div>
          <label>
            یادداشت ثبت‌نام
            <textarea
              rows={3}
              maxLength={3000}
              value={v.note}
              onChange={(e) => set({ ...v, note: e.target.value })}
            />
          </label>
        </>
      )}
    />
  );
}
