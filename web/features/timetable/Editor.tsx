"use client";
import { useSoftReload } from "../workspace/SoftReload";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { AsyncRecordPicker } from "../../components/forms/AsyncRecordPicker";
import { PersianDateField } from "../../components/forms/PersianDateField";
import { DeleteButton } from "../deletion/DeleteButton";
import { RecordActions } from "../deletion/RecordActions";
import { BellPreview } from "./Preview";
import { SlotRow } from "./SlotRow";
import {
  weekdays,
  inputOf,
  type BellInput,
  type BellRecord,
  type BellChoice,
  type BellSlot,
} from "./types";
export function BellEditor({
  center,
  year,
  initial,
  canEdit,
  periodTitle,
}: {
  center: string;
  year: BellChoice;
  initial?: BellRecord;
  canEdit: boolean;
  periodTitle?: string;
}) {
  const softReload = useSoftReload();
  const router = useRouter(),
    root = "/workspace/" + encodeURIComponent(center) + "/calendar/bells",
    api = "/api/centers/" + encodeURIComponent(center) + "/bell-patterns";
  const [value, setValue] = useState<BellInput>(() =>
      initial
        ? inputOf(initial)
        : {
            yearId: year.id,
            periodId: "",
            title: "",
            startsOn: year.startsOn,
            endsOn: year.endsOn,
            active: true,
            shifts: [],
            slots: [],
          },
    ),
    [record, setRecord] = useState(initial),
    [shiftId, S] = useState(initial?.shifts[0]?.id || ""),
    [day, D] = useState(6),
    [reason, R] = useState(""),
    [dirty, Dirty] = useState(false),
    [busy, B] = useState(false),
    [error, E] = useState(""),
    [stale, Stale] = useState(false),
    [notice, N] = useState(""),
    [confirm, C] = useState<null | { message: string; run: () => void }>(null),
    [copyDays, CD] = useState<number[]>([]),
    [period, P] = useState<BellChoice | null>(null);
  const request = useRef(""),
    form = useRef<HTMLFormElement>(null),
    editable = canEdit && year.active && !stale;
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (dirty) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  function edit(p: Partial<BellInput>) {
    setValue((v) => ({ ...v, ...p }));
    Dirty(true);
    request.current = "";
    E("");
    N("");
  }
  const shift = value.shifts.find((s) => s.id === shiftId),
    slots = value.slots
      .filter((s) => s.shiftId === shiftId && s.weekday === day)
      .sort((a, b) => a.startMinute - b.startMinute);
  function addShift() {
    const id = crypto.randomUUID();
    edit({
      shifts: [
        ...value.shifts,
        { id, title: "شیفت " + (value.shifts.length + 1).toLocaleString("fa") },
      ],
    });
    S(id);
    CD([]);
  }
  function changeSlot(id: string, p: Partial<BellSlot>) {
    edit({ slots: value.slots.map((s) => (s.id === id ? { ...s, ...p } : s)) });
  }
  function addSlot(kind: "teaching" | "break") {
    const end = slots.at(-1)?.endMinute ?? -1;
    if (end >= 1440) {
      E("در این روز زمان خالی پس از آخرین زنگ وجود ندارد.");
      return;
    }
    edit({
      slots: [
        ...value.slots,
        {
          id: crypto.randomUUID(),
          shiftId,
          weekday: day,
          title:
            kind === "break"
              ? "استراحت " +
                (
                  slots.filter((s) => s.kind === "break").length + 1
                ).toLocaleString("fa")
              : "زنگ " +
                (
                  slots.filter((s) => s.kind === "teaching").length + 1
                ).toLocaleString("fa"),
          kind,
          startMinute: end,
          endMinute: -1,
        },
      ],
    });
  }
  function copy() {
    if (!copyDays.length || !slots.length) return;
    const apply = () => {
      edit({
        slots: [
          ...value.slots.filter(
            (s) => s.shiftId !== shiftId || !copyDays.includes(s.weekday),
          ),
          ...copyDays.flatMap((weekday) =>
            slots.map((s) => ({ ...s, id: crypto.randomUUID(), weekday })),
          ),
        ],
      });
      CD([]);
      N("ساعت‌بندی در روزهای انتخاب‌شده کپی شد؛ برای ثبت نهایی ذخیره کنید.");
    };
    if (
      value.slots.some(
        (s) => s.shiftId === shiftId && copyDays.includes(s.weekday),
      )
    ) {
      C({
        message: "ساعت‌بندی روزهای مقصد جایگزین می‌شود. ادامه می‌دهید؟",
        run: apply,
      });
    } else apply();
  }
  function validate() {
    if (!value.shifts.length || !value.slots.length)
      return "حداقل یک شیفت و یک زنگ تدریس تعریف کنید.";
    if (!value.periodId) return "دورهٔ تحصیلی را انتخاب کنید.";
    for (const sh of value.shifts) {
      if (!sh.title.trim()) return "عنوان شیفت را وارد کنید.";
      if (!value.slots.some((s) => s.shiftId === sh.id))
        return "برای هر شیفت ساعت‌بندی تعریف کنید.";
      for (const d of weekdays) {
        const list = value.slots
          .filter((s) => s.shiftId === sh.id && s.weekday === d.id)
          .sort((a, b) => a.startMinute - b.startMinute);
        if (list.length && !list.some((s) => s.kind === "teaching"))
          return sh.title + "، " + d.title + ": حداقل یک زنگ تدریس لازم است.";
        for (let i = 0; i < list.length; i++) {
          const s = list[i];
          if (
            !s.title.trim() ||
            s.startMinute < 0 ||
            s.endMinute <= s.startMinute ||
            s.endMinute > 1440
          )
            return (
              sh.title + "، " + d.title + ": عنوان و ساعت زنگ‌ها را بررسی کنید."
            );
          if (i && list[i - 1].endMinute > s.startMinute)
            return (
              sh.title + "، " + d.title + ": زنگ‌ها یا استراحت هم‌پوشانی دارند."
            );
        }
      }
    }
    return "";
  }
  async function save(e: FormEvent) {
    e.preventDefault();
    if (busy || !editable) return;
    const message = validate();
    if (message) {
      E(message);
      return;
    }
    B(true);
    E("");
    N("");
    try {
      request.current ||= crypto.randomUUID();
      const response = await fetch(api + (record ? "/" + record.id : ""), {
        method: record ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          requestId: request.current,
          expectedRevision: record?.revision || 0,
          reason,
          value: inputOf(value),
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        if (response.status === 409) Stale(true);
        throw Error(data.error || data.message || "ذخیرهٔ ساعت‌بندی انجام نشد.");
      }
      setRecord(data);
      setValue(inputOf(data));
      Dirty(false);
      R("");
      request.current = "";
      N("الگوی ساعت‌بندی ذخیره شد.");
      if (!record) router.replace(root + "/" + data.id);
      router.refresh();
    } catch (err) {
      E(err instanceof Error ? err.message : "ارتباط با سامانه برقرار نشد.");
    } finally {
      B(false);
    }
  }
  return (
    <div className="bell-editor-layout">
      <form
        ref={form}
        onSubmit={save}
        className="bell-editor"
        aria-label="ساعت‌بندی مدرسه"
      >
        <div className="bell-section-title">
          <div>
            <span className="bell-eyebrow">تنظیمات برنامهٔ هفتگی</span>
            <h2>{record ? "ویرایش ساعت‌بندی" : "الگوی جدید ساعت‌بندی"}</h2>
          </div>
          {record && (
            <RecordActions>
              <DeleteButton
                center={center}
                resource="bell-patterns"
                recordKey={record.id}
                redirectTo={root + "?year=" + year.id}
              />
            </RecordActions>
          )}
        </div>
        <fieldset disabled={!editable || busy} className="bell-fields">
          <section className="bell-section">
            <h3>۱. مشخصات و بازهٔ اعتبار</h3>
            <div className="bell-form-grid">
              <label>
                عنوان الگو
                <input
                  required
                  maxLength={200}
                  value={value.title}
                  onChange={(e) => edit({ title: e.target.value })}
                  placeholder="مثلاً ساعت‌بندی نیمسال اول"
                />
              </label>
              <div>
                <AsyncRecordPicker
                  label="دورهٔ تحصیلی"
                  endpoint={api + "/options?kind=periods&yearId=" + year.id}
                  value={value.periodId}
                  selectedTitle={period?.title || periodTitle}
                  disabled={!editable || busy}
                  onChange={(item) => {
                    P(item as BellChoice | null);
                    edit({
                      periodId: item?.id || "",
                      ...(item
                        ? {
                            startsOn: (item as BellChoice).startsOn,
                            endsOn: (item as BellChoice).endsOn,
                          }
                        : {}),
                    });
                  }}
                />
              </div>
              <PersianDateField
                label="آغاز اعتبار"
                value={value.startsOn}
                onChange={(startsOn) => edit({ startsOn })}
                required
              />
              <PersianDateField
                label="پایان اعتبار"
                value={value.endsOn}
                onChange={(endsOn) => edit({ endsOn })}
                required
              />
            </div>
            <label className="bell-checkbox">
              <input
                type="checkbox"
                checked={value.active}
                onChange={(e) => edit({ active: e.target.checked })}
              />
              فعال برای انتخاب در برنامه‌ریزی
            </label>
            <p className="bell-hint">
              ساعت‌ها بر اساس {year.timezone} هستند. این تنظیمات، معادل ساعت
              آموزشی سال را تغییر نمی‌دهند.
            </p>
          </section>
          <section className="bell-section">
            <div className="bell-section-title">
              <h3>۲. شیفت و روز کاری</h3>
              {value.shifts.length < 12 && (
                <button type="button" className="secondary" onClick={addShift}>
                  + افزودن شیفت
                </button>
              )}
            </div>
            {value.shifts.length ? (
              <>
                <div
                  className="bell-tabs"
                  role="group"
                  aria-label="انتخاب شیفت"
                >
                  {value.shifts.map((s) => (
                    <button
                      type="button"
                      key={s.id}
                      aria-pressed={s.id === shiftId}
                      onClick={() => {
                        S(s.id);
                        CD([]);
                      }}
                    >
                      {s.title || "بدون عنوان"}
                    </button>
                  ))}
                </div>
                {shift && (
                  <div className="bell-shift-title">
                    <label>
                      عنوان شیفت
                      <input
                        required
                        value={shift.title}
                        maxLength={80}
                        onChange={(e) =>
                          edit({
                            shifts: value.shifts.map((s) =>
                              s.id === shiftId
                                ? { ...s, title: e.target.value }
                                : s,
                            ),
                          })
                        }
                      />
                    </label>
                    <button
                      type="button"
                      className="bell-remove"
                      onClick={() =>
                        C({
                          message: "این شیفت و همهٔ زنگ‌های آن از فرم حذف شوند؟",
                          run: () => {
                            const next = value.shifts.filter(
                              (s) => s.id !== shiftId,
                            );
                            edit({
                              shifts: next,
                              slots: value.slots.filter(
                                (s) => s.shiftId !== shiftId,
                              ),
                            });
                            S(next[0]?.id || "");
                          },
                        })
                      }
                    >
                      حذف شیفت
                    </button>
                  </div>
                )}
                <div
                  className="bell-tabs bell-days"
                  role="group"
                  aria-label="روزهای هفته"
                >
                  {weekdays.map((d) => (
                    <button
                      type="button"
                      key={d.id}
                      aria-pressed={day === d.id}
                      onClick={() => {
                        D(d.id);
                        CD([]);
                      }}
                    >
                      {d.title}
                      <small>
                        {value.slots
                          .filter(
                            (s) =>
                              s.shiftId === shiftId &&
                              s.weekday === d.id &&
                              s.kind === "teaching",
                          )
                          .length.toLocaleString("fa")}{" "}
                        زنگ
                      </small>
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <div className="bell-empty">
                <strong>ابتدا یک شیفت تعریف کنید</strong>
                <p>سپس روز و ساعت زنگ‌های همان شیفت را مشخص کنید.</p>
              </div>
            )}
          </section>
          {shift && (
            <section className="bell-section">
              <div className="bell-section-title">
                <div>
                  <h3>
                    ۳. ساعت‌بندی {weekdays.find((d) => d.id === day)?.title}
                  </h3>
                  <p className="bell-hint">
                    زنگ‌ها و استراحت‌ها را به ترتیب زمان وارد کنید.
                  </p>
                </div>
                <div className="bell-inline-actions">
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => addSlot("teaching")}
                  >
                    + زنگ تدریس
                  </button>
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => addSlot("break")}
                  >
                    + استراحت
                  </button>
                </div>
              </div>
              {slots.length ? (
                <div className="bell-slot-list">
                  {slots.map((s, index) => (
                    <SlotRow
                      key={s.id}
                      slot={s}
                      index={index}
                      onChange={(patch) => changeSlot(s.id, patch)}
                      onRemove={() =>
                        edit({
                          slots: value.slots.filter((x) => x.id !== s.id),
                        })
                      }
                    />
                  ))}
                </div>
              ) : (
                <div className="bell-empty">
                  <strong>این روز هنوز زنگ ندارد</strong>
                  <p>روز بدون زنگ در این شیفت، روز کاری محسوب نمی‌شود.</p>
                </div>
              )}
              {slots.length > 0 && (
                <div className="bell-copy">
                  <h4>کپی ساعت‌بندی این روز</h4>
                  <p>برای روزهای هم‌ساعت، زنگ‌ها را دوباره وارد نکنید.</p>
                  <div className="bell-copy-days">
                    {weekdays
                      .filter((d) => d.id !== day)
                      .map((d) => (
                        <label key={d.id}>
                          <input
                            type="checkbox"
                            checked={copyDays.includes(d.id)}
                            onChange={(e) =>
                              CD(
                                e.target.checked
                                  ? [...copyDays, d.id]
                                  : copyDays.filter((x) => x !== d.id),
                              )
                            }
                          />
                          {d.title}
                        </label>
                      ))}
                  </div>
                  <button
                    type="button"
                    className="secondary"
                    disabled={!copyDays.length}
                    onClick={copy}
                  >
                    کپی در روزهای انتخاب‌شده
                  </button>
                </div>
              )}
            </section>
          )}
          <section className="bell-section">
            <label>
              دلیل ثبت یا تغییر
              <textarea
                aria-label="دلیل ثبت یا تغییر"
                required
                maxLength={1500}
                value={reason}
                onChange={(e) => {
                  R(e.target.value);
                  Dirty(true);
                  request.current = "";
                }}
                placeholder="برای ثبت در تاریخچهٔ تغییرات"
              />
            </label>
          </section>
        </fieldset>
        {confirm && (
          <div className="bell-confirm" role="alert">
            <p>{confirm.message}</p>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                confirm.run();
                C(null);
              }}
            >
              تأیید تغییر
            </button>
            <button type="button" className="secondary" onClick={() => C(null)}>
              انصراف
            </button>
          </div>
        )}
        {error && (
          <p role="alert" className="bell-error">
            {error}
          </p>
        )}
        {notice && (
          <p role="status" className="bell-notice">
            {notice}
          </p>
        )}
        {stale && (
          <button
            type="button"
            className="secondary"
            onClick={() => softReload()}
          >
            بازخوانی نسخهٔ جدید
          </button>
        )}
        <footer className="bell-save">
          <span>
            {dirty
              ? "تغییرات ذخیره نشده است."
              : "ساعت‌بندی، تخصیص درس یا رزرو منابع نیست."}
          </span>
          {canEdit && (
            <button disabled={!editable || busy || !!confirm}>
              {busy ? "در حال ذخیره…" : "ذخیرهٔ ساعت‌بندی"}
            </button>
          )}
        </footer>
      </form>
      <div className="bell-preview-column">
        {value.shifts.length > 1 && (
          <div
            className="bell-preview-shifts"
            role="group"
            aria-label="شیفت پیش‌نمایش"
          >
            {value.shifts.map((sh) => (
              <button
                type="button"
                className="secondary"
                key={sh.id}
                aria-pressed={sh.id === shiftId}
                onClick={() => S(sh.id)}
              >
                {sh.title}
              </button>
            ))}
          </div>
        )}
        <BellPreview value={value} shiftId={shiftId} />
      </div>
    </div>
  );
}
