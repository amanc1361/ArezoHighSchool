"use client";
import { RecordDialog } from "../../components/forms/RecordDialog";
import { AsyncRecordPicker } from "../../components/forms/AsyncRecordPicker";
import { PersianDateField } from "../../components/forms/PersianDateField";
import { clock, type Choice, type Input, type Record, scopes } from "./types";
type Draft = Input & {
  id: string;
  revision: number;
  resourceTitle: string;
  allDay: boolean;
};
export function BlackoutAction({
  center,
  year,
  initial,
}: {
  center: string;
  year: Choice;
  initial?: Record;
}) {
  const root = "/api/centers/" + encodeURIComponent(center) + "/calendar",
    value: Draft = initial
      ? {
          ...initial,
          reason: "",
          allDay: initial.startMinute === 0 && initial.endMinute === 1440,
        }
      : {
          id: "",
          revision: 0,
          yearId: year.id,
          title: "",
          scope: "center",
          resourceId: "",
          resourceTitle: "",
          startsOn: "",
          endsOn: "",
          startMinute: 0,
          endMinute: 1440,
          reason: "",
          active: true,
          allDay: true,
        };
  return (
    <RecordDialog
      center={center}
      resource="calendar-blackouts"
      endpoint={root + "/blackouts" + (initial ? "/" + initial.id : "")}
      initial={value}
      title={initial ? "ویرایش تعطیلی و مسدودی" : "تعریف تعطیلی و مسدودی"}
      trigger={initial ? "ویرایش" : "+ تعریف مسدودی"}
      validate={(v) =>
        !v.title.trim() ||
        !v.reason.trim() ||
        !v.startsOn ||
        !v.endsOn ||
        (v.scope !== "center" && !v.resourceId)
          ? "عنوان، منبع، تاریخ و دلیل را کامل کنید."
          : v.startsOn > v.endsOn
            ? "پایان بازه نباید پیش از آغاز آن باشد."
            : v.startsOn < year.startsOn || v.endsOn > year.endsOn
              ? "بازه باید داخل سال تحصیلی انتخاب‌شده باشد."
              : v.startMinute >= v.endMinute
                ? "ساعت پایان باید پس از ساعت آغاز باشد."
                : ""
      }
      toPayload={(v) => ({
        yearId: v.yearId,
        title: v.title,
        scope: v.scope,
        resourceId: v.resourceId,
        startsOn: v.startsOn,
        endsOn: v.endsOn,
        startMinute: v.allDay ? 0 : v.startMinute,
        endMinute: v.allDay ? 1440 : v.endMinute,
        reason: v.reason,
        active: v.active,
      })}
      fields={(v, set) => (
        <>
          <p className="education-form-intro">
            {year.title} · ساعت‌ها بر اساس <bdi>{year.timezone}</bdi> هستند.
            مسدودی ساعتی در تک‌تک روزهای بازه اعمال می‌شود.
          </p>
          <label>
            عنوان مسدودی
            <input
              required
              value={v.title}
              maxLength={500}
              placeholder="مثلاً تعطیلی مرکز یا تعمیر کارگاه"
              onChange={(e) => set({ ...v, title: e.target.value })}
            />
          </label>
          <fieldset className="calendar-scope-options">
            <legend>این محدودیت برای کجاست؟</legend>
            {Object.entries(scopes).map(([scope, title]) => (
              <label key={scope}>
                <input
                  type="radio"
                  name="blackout-scope"
                  value={scope}
                  checked={v.scope === scope}
                  onChange={() =>
                    set({
                      ...v,
                      scope: scope as Input["scope"],
                      resourceId: "",
                      resourceTitle: "",
                    })
                  }
                />
                <span>{title}</span>
              </label>
            ))}
          </fieldset>
          {v.scope !== "center" && (
            <AsyncRecordPicker<Choice>
              label={v.scope === "space" ? "فضای مسدودشده" : "دبیر مسدودشده"}
              endpoint={
                root +
                "/options?" +
                new URLSearchParams({ kind: v.scope, yearId: year.id })
              }
              value={v.resourceId}
              selectedTitle={v.resourceTitle}
              onChange={(item) =>
                set({ ...v, resourceId: item.id, resourceTitle: item.title })
              }
            />
          )}
          <div className="education-two">
            <PersianDateField
              label="آغاز مسدودی"
              value={v.startsOn}
              onChange={(startsOn) =>
                set({ ...v, startsOn, endsOn: v.endsOn || startsOn })
              }
            />
            <PersianDateField
              label="پایان مسدودی"
              value={v.endsOn}
              onChange={(endsOn) => set({ ...v, endsOn })}
            />
          </div>
          <label className="calendar-check">
            <input
              type="checkbox"
              checked={v.allDay}
              onChange={(e) =>
                set({
                  ...v,
                  allDay: e.target.checked,
                  startMinute: e.target.checked ? 0 : 480,
                  endMinute: e.target.checked ? 1440 : 600,
                })
              }
            />
            <span>تمام روز مسدود باشد</span>
          </label>
          {!v.allDay && (
            <div className="education-two">
              <label>
                ساعت آغاز
                <input
                  type="time"
                  required
                  value={clock(v.startMinute)}
                  onChange={(e) => {
                    const [h, m] = e.target.value.split(":").map(Number);
                    set({ ...v, startMinute: h * 60 + m });
                  }}
                />
              </label>
              <label>
                ساعت پایان
                <input
                  type="time"
                  required
                  disabled={v.endMinute === 1440}
                  value={v.endMinute === 1440 ? "" : clock(v.endMinute)}
                  onChange={(e) => {
                    const [h, m] = e.target.value.split(":").map(Number);
                    set({ ...v, endMinute: h * 60 + m });
                  }}
                />
              </label>
            </div>
          )}
          {!v.allDay && (
            <label className="calendar-check">
              <input
                type="checkbox"
                checked={v.endMinute === 1440}
                onChange={(e) =>
                  set({
                    ...v,
                    endMinute: e.target.checked
                      ? 1440
                      : Math.min(1439, v.startMinute + 60),
                  })
                }
              />
              <span>پایان در نیمه‌شب (۲۴:۰۰)</span>
            </label>
          )}
          <label>
            دلیل ثبت یا تغییر
            <textarea
              required
              rows={3}
              maxLength={3000}
              placeholder="علت این محدودیت یا تغییر را برای تاریخچه بنویسید"
              value={v.reason}
              onChange={(e) => set({ ...v, reason: e.target.value })}
            />
          </label>
          <label className="calendar-check">
            <input
              type="checkbox"
              checked={v.active}
              onChange={(e) => set({ ...v, active: e.target.checked })}
            />
            <span>محدودیت فعال باشد</span>
          </label>
        </>
      )}
    />
  );
}
