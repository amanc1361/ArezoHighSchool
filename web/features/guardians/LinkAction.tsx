"use client";
import { RecordDialog } from "../../components/forms/RecordDialog";
import { AsyncRecordPicker } from "../../components/forms/AsyncRecordPicker";
import { PersianDateField } from "../../components/forms/PersianDateField";
import type { Link, Input, Settings, Choice } from "./types";
type Draft = Input & {
  id: string;
  revision: number;
  guardianName: string;
  studentName: string;
};
export function LinkAction({
  center,
  settings,
  initial,
  student,
}: {
  center: string;
  settings: Settings;
  initial?: Link;
  student?: Choice;
}) {
  const api = `/api/centers/${encodeURIComponent(center)}/guardians`;
  const value: Draft = initial
    ? { ...initial, reason: "" }
    : {
        id: "",
        revision: 0,
        guardian: "",
        guardianName: "",
        student: student?.id || "",
        studentName: student?.title || "",
        kind: "",
        startsOn: settings.today,
        endsOn: "",
        active: true,
        scopes: {
          enrollment: true,
          classes: false,
          units: false,
          attendance: false,
          learning: false,
        },
        reason: "",
      };
  return (
    <RecordDialog
      center={center}
      resource="guardian-links"
      size="wide"
      initial={value}
      endpoint={api + "/links" + (initial ? "/" + initial.id : "")}
      title={
        initial ? "ویرایش ارتباط و دسترسی ولی" : "تعریف ارتباط ولی و هنرجو"
      }
      trigger={initial ? "ویرایش دسترسی" : "+ ارتباط جدید"}
      toPayload={(v) => ({
        guardian: v.guardian,
        student: v.student,
        kind: v.kind,
        startsOn: v.startsOn,
        endsOn: v.endsOn,
        active: v.active,
        scopes: v.scopes,
        reason: v.reason,
      })}
      validate={(v) =>
        !v.guardian ||
        !v.student ||
        !v.kind ||
        !v.startsOn ||
        !v.endsOn ||
        !v.reason.trim()
          ? "ولی، هنرجو، نسبت، بازه و دلیل ثبت یا تغییر را کامل کنید."
          : v.guardian === v.student
            ? "ولی و هنرجو باید دو حساب متفاوت باشند."
            : v.active && !Object.values(v.scopes).some(Boolean)
              ? "برای ارتباط فعال، حداقل یک بخش قابل مشاهده را مشخص کنید."
              : ""
      }
      fields={(v, set) => (
        <>
          <p className="education-form-intro">
            بازهٔ زیر، مدت دسترسی و محدودهٔ سوابق قابل‌مشاهدهٔ همین هنرجو را مشخص
            می‌کند.
          </p>
          {initial ? (
            <div className="guardian-person-pair">
              <div>
                <small>هنرجو</small>
                <strong>{v.studentName}</strong>
                <bdi>{v.student}</bdi>
              </div>
              <div>
                <small>ولی</small>
                <strong>{v.guardianName}</strong>
                <bdi>{v.guardian}</bdi>
              </div>
            </div>
          ) : (
            <div className="education-two">
              <AsyncRecordPicker<Choice>
                endpoint={api + "/options?kind=students"}
                label="هنرجو"
                value={v.student}
                selectedTitle={v.studentName}
                onChange={(item) =>
                  set({ ...v, student: item.id, studentName: item.title })
                }
              />
              <AsyncRecordPicker<Choice>
                endpoint={api + "/options?kind=guardians"}
                label="حساب ولی"
                value={v.guardian}
                selectedTitle={v.guardianName}
                onChange={(item) =>
                  set({ ...v, guardian: item.id, guardianName: item.title })
                }
              />
            </div>
          )}
          <div className="guardian-relationship-row">
            <label>
              نسبت با هنرجو
              <select
                aria-label="نسبت با هنرجو"
                required
                value={v.kind}
                onChange={(e) => set({ ...v, kind: e.target.value })}
              >
                <option value="">انتخاب نسبت</option>
                {settings.kinds.map((k) => (
                  <option key={k.code} value={k.code}>
                    {k.title}
                  </option>
                ))}
              </select>
            </label>
            <PersianDateField
              label="آغاز ارتباط و محدودهٔ سوابق"
              value={v.startsOn}
              onChange={(startsOn) => set({ ...v, startsOn })}
            />
            <PersianDateField
              label="پایان ارتباط و دسترسی"
              value={v.endsOn}
              onChange={(endsOn) => set({ ...v, endsOn })}
            />
          </div>
          <section className="guardian-scope-fields">
            <div className="guardian-permissions-heading">
              <h3>بخش‌های قابل مشاهده برای این ولی</h3>{" "}
              <label className="education-toggle">
                <input
                  type="checkbox"
                  checked={v.active}
                  onChange={(e) => set({ ...v, active: e.target.checked })}
                />
                ارتباط فعال باشد
              </label>
            </div>
            {(
              [
                [
                  "enrollment",
                  "پروندهٔ تحصیلی",
                  "رشته، پایه و اطلاعات ثبت‌نام در محدودهٔ ارتباط",
                ],
                ["classes", "کلاس‌ها", "نام کلاس‌ها و بازهٔ عضویت قابل مشاهده"],
                ["units", "درس‌ها", "نام ارائه‌های انتخاب‌شده و بازهٔ مربوط"],
                [
                  "attendance",
                  "گزارش حضور",
                  "وضعیت نهایی جلسات در محدودهٔ ارتباط؛ بدون یادداشت خصوصی",
                ],
                [
                  "learning",
                  "فعالیت‌ها و نتایج",
                  "فعالیت‌های آغازشده و نمره و بازخورد منتشرشدهٔ همین هنرجو",
                ],
              ] as const
            ).map(([key, title, description]) => (
              <label key={key}>
                <input
                  type="checkbox"
                  checked={v.scopes[key]}
                  onChange={(e) =>
                    set({
                      ...v,
                      scopes: { ...v.scopes, [key]: e.target.checked },
                    })
                  }
                />
                <span>
                  <strong>{title}</strong>
                  <small>{description}</small>
                </span>
              </label>
            ))}
          </section>
          <label>
            دلیل ثبت یا تغییر ارتباط
            <textarea
              required
              rows={2}
              maxLength={2000}
              value={v.reason}
              placeholder="مثلاً ثبت با بررسی مسئول آموزش، اصلاح محدوده یا لغو دسترسی"
              onChange={(e) => set({ ...v, reason: e.target.value })}
            />
          </label>
        </>
      )}
    />
  );
}
