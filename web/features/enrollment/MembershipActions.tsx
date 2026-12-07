"use client";
import { RecordDialog } from "../../components/forms/RecordDialog";
import { AsyncRecordPicker } from "../../components/forms/AsyncRecordPicker";
import { PersianDateField } from "../../components/forms/PersianDateField";
import { date } from "./types";
import type { Choice, Profile } from "./types";
function Range({
  value,
  onChange,
}: {
  value: { startsOn: string; endsOn: string };
  onChange: (v: { startsOn: string; endsOn: string }) => void;
}) {
  return (
    <div className="education-two">
      <PersianDateField
        label="از تاریخ"
        value={value.startsOn}
        onChange={(startsOn) => onChange({ ...value, startsOn })}
      />
      <PersianDateField
        label="تا تاریخ"
        value={value.endsOn}
        onChange={(endsOn) => onChange({ ...value, endsOn })}
      />
    </div>
  );
}
export function PlacementAction({
  center,
  profile,
}: {
  center: string;
  profile: Profile;
}) {
  const api = `/api/centers/${encodeURIComponent(center)}/enrollment`;
  return (
    <RecordDialog
      center={center}
      resource="placement-command"
      toPayload={(v) => ({
        classId: v.classId,
        startsOn: v.startsOn,
        endsOn: v.endsOn,
      })}
      initial={{
        id: "",
        revision: profile.revision,
        classId: "",
        title: "",
        startsOn: profile.startsOn,
        endsOn: profile.endsOn,
      }}
      endpoint={api + "/" + profile.id + "/classes"}
      title="تخصیص هنرجو به کلاس"
      trigger="+ عضویت در کلاس"
      validate={(v) => (!v.classId ? "کلاس را انتخاب کنید." : "")}
      fields={(v, set) => (
        <>
          <p className="education-form-intro">
            فقط کلاس‌های سال، رشته و پایهٔ همین پرونده نمایش داده می‌شوند. ظرفیت
            در کل بازه بررسی می‌شود.
          </p>
          <AsyncRecordPicker<Choice>
            endpoint={api + "/options?kind=classes&profileId=" + profile.id}
            label="کلاس"
            value={v.classId}
            selectedTitle={v.title}
            onChange={(item) =>
              set({ ...v, classId: item.id, title: item.title })
            }
          />
          <Range value={v} onChange={(range) => set({ ...v, ...range })} />
        </>
      )}
    />
  );
}
export function TransferAction({
  center,
  profile,
  membershipId,
}: {
  center: string;
  profile: Profile;
  membershipId: string;
}) {
  const api = `/api/centers/${encodeURIComponent(center)}/enrollment`;
  return (
    <RecordDialog
      center={center}
      resource="transfer-command"
      appearance="secondary"
      toPayload={(v) => ({
        membershipId: v.membershipId,
        classId: v.classId,
        effectiveOn: v.effectiveOn,
        reason: v.reason,
      })}
      initial={{
        id: "",
        revision: profile.revision,
        membershipId,
        classId: "",
        title: "",
        effectiveOn: "",
        reason: "",
      }}
      endpoint={api + "/" + profile.id + "/transfer"}
      title="انتقال به کلاس دیگر"
      trigger="انتقال کلاس"
      validate={(v) =>
        !v.classId || !v.effectiveOn || !v.reason.trim()
          ? "مقصد، تاریخ مؤثر و دلیل انتقال را وارد کنید."
          : ""
      }
      fields={(v, set) => (
        <>
          <p className="education-form-intro">
            عضویت قبلی و انتخاب واحدهای آن تا روز قبل از انتقال حفظ می‌شوند.
            برای کلاس مقصد باید واحدهای جدید انتخاب کنید. انتخاب واحدی که بعد از
            تاریخ انتقال شروع می‌شود باید ابتدا تعیین تکلیف شود.
          </p>
          <AsyncRecordPicker<Choice>
            endpoint={api + "/options?kind=classes&profileId=" + profile.id}
            label="کلاس مقصد"
            value={v.classId}
            selectedTitle={v.title}
            onChange={(item) =>
              set({ ...v, classId: item.id, title: item.title })
            }
          />
          <PersianDateField
            label="تاریخ مؤثر انتقال"
            value={v.effectiveOn}
            onChange={(effectiveOn) => set({ ...v, effectiveOn })}
          />
          <label>
            دلیل انتقال
            <textarea
              required
              rows={3}
              maxLength={1000}
              value={v.reason}
              onChange={(e) => set({ ...v, reason: e.target.value })}
            />
          </label>
        </>
      )}
    />
  );
}
export function SelectionAction({
  center,
  profile,
}: {
  center: string;
  profile: Profile;
}) {
  const api = `/api/centers/${encodeURIComponent(center)}/enrollment`;
  return (
    <RecordDialog
      center={center}
      resource="selection-command"
      toPayload={(v) => ({
        membershipId: v.membershipId,
        offeringId: v.offeringId,
        startsOn: v.startsOn,
        endsOn: v.endsOn,
      })}
      initial={{
        id: "",
        revision: profile.revision,
        membershipId: profile.classes.at(-1)?.id || "",
        offeringId: "",
        title: "",
        startsOn: profile.classes.at(-1)?.startsOn || profile.startsOn,
        endsOn: profile.classes.at(-1)?.endsOn || profile.endsOn,
      }}
      endpoint={api + "/" + profile.id + "/units"}
      title="انتخاب واحد هنرجو"
      trigger="+ انتخاب واحد"
      validate={(v) =>
        !v.membershipId || !v.offeringId
          ? "عضویت کلاس و ارائهٔ درس را انتخاب کنید."
          : ""
      }
      fields={(v, set) => (
        <>
          <p className="education-form-intro">
            ارائهٔ انتخاب‌شده باید متعلق به کلاس هنرجو باشد. تاریخ‌ها را داخل
            دورهٔ ارائه و عضویت کلاس تعیین کنید؛ ظرفیت هنگام ثبت دوباره بررسی
            می‌شود.
          </p>
          <label>
            عضویت کلاس
            <select
              value={v.membershipId}
              onChange={(e) => {
                const m = profile.classes.find((m) => m.id === e.target.value);
                set({
                  ...v,
                  membershipId: e.target.value,
                  offeringId: "",
                  title: "",
                  startsOn: m?.startsOn || "",
                  endsOn: m?.endsOn || "",
                });
              }}
            >
              {profile.classes.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.title} · {date(m.startsOn)} تا {date(m.endsOn)}
                </option>
              ))}
            </select>
          </label>
          <AsyncRecordPicker<Choice>
            key={v.membershipId}
            endpoint={
              api +
              "/options?kind=offerings&profileId=" +
              profile.id +
              "&membershipId=" +
              v.membershipId
            }
            label="ارائهٔ درس"
            value={v.offeringId}
            selectedTitle={v.title}
            onChange={(item) => {
              const m = profile.classes.find((m) => m.id === v.membershipId);
              set({
                ...v,
                offeringId: item.id,
                title: item.title,
                startsOn:
                  item.startsOn && m && item.startsOn > m.startsOn
                    ? item.startsOn
                    : m?.startsOn || v.startsOn,
                endsOn:
                  item.endsOn && m && item.endsOn < m.endsOn
                    ? item.endsOn
                    : m?.endsOn || v.endsOn,
              });
            }}
          />
          <Range
            key={v.membershipId + ":" + v.offeringId}
            value={v}
            onChange={(range) => set({ ...v, ...range })}
          />
        </>
      )}
    />
  );
}
