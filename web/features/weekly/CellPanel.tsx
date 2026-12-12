"use client";
import {TimeSuggestions} from "./TimeSuggestions";
import type {Input} from "./types";
import plannerStyles from "./editor-layout.module.css";
import { useEffect, useId, useRef, useState } from "react";
import { AsyncRecordPicker } from "../../components/forms/AsyncRecordPicker";
import {
  clock,
  weekdays,
  type Choice,
  type Entry,
  type Pattern,
  type Slot,
  type Report,
} from "./types";
import { ModalSurface } from "../../components/overlays/ModalSurface";
import type { Cell } from "./Grid";
export function CellPanel({
  cell,
  plan,
  planId,
  pattern,
  classes,
  offerings,
  instructors,
  spaces,
  center,
  yearId,
  report,
  editable,
  onApply,
  onRemove,
  onClose,
  onTransfer,
}: {
  cell: Cell;
  plan: Input;
  planId: string;
  pattern: Pattern;
  classes: Choice[];
  offerings: Choice[];
  instructors: Choice[];
  spaces: Choice[];
  center: string;
  yearId: string;
  report: Report | null;
  editable: boolean;
  onApply: (entry: Entry, choices: Choice[]) => string | void;
  onRemove: (id: string) => void;
  onClose: () => void;
  onTransfer: (entry: Entry, kind: "copy" | "move") => void;
}) {
  const [entry, E] = useState<Entry>(() =>
      cell.entry
        ? {
            ...cell.entry,
            slotIds: [...cell.entry.slotIds],
            instructorIds: [...cell.entry.instructorIds],
          }
        : {
            id: crypto.randomUUID(),
            classId: cell.classId,
            offeringId: "",
            spaceId: "",
            slotIds: [cell.slot.id],
            instructorIds: [],
            lessonKind: "theory",
            note: "",
          },
    ),
    [choices, C] = useState<Choice[]>([]),
    [error, X] = useState(""),
    [confirm, F] = useState<string | null>(null),
    [pending, P] = useState<Choice | null>(null);
  const noteId = useId();
  const heading = useRef<HTMLHeadingElement>(null),
    api =
      "/api/centers/" + encodeURIComponent(center) + "/weekly-plans/options?",
    all = [...choices, ...offerings, ...instructors, ...spaces],
    title = (id: string) => all.find((x) => x.id === id)?.title || "";
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, []);
  const slots = pattern.slots
      .filter(
        (s) =>
          s.shiftId === cell.slot.shiftId &&
          s.weekday === cell.slot.weekday &&
          s.kind === "teaching",
      )
      .sort((a, b) => a.startMinute - b.startMinute),
    issues = report?.blockers.filter((x) => x.entryId === entry.id) || [];
  function chooseOffering(item: Choice) {
    C((v) => [item, ...v]);
    E((v) => ({
      ...v,
      offeringId: item.id,
      spaceId: item.spaceId,
      instructorIds: [],
      lessonKind: item.theoryMinutes > 0 ? "theory" : "practical",
    }));
    P(null);
  }
  function toggleSlot(slot: Slot) {
    const ids = entry.slotIds.includes(slot.id)
      ? entry.slotIds.filter((id) => id !== slot.id)
      : [...entry.slotIds, slot.id];
    if (ids.length) E({ ...entry, slotIds: ids });
  }
  function apply() {
    X("");
    if (!entry.offeringId || !entry.spaceId || !entry.instructorIds.length) {
      X("درس، فضای برگزاری و حداقل یک دبیر را انتخاب کنید.");
      return;
    }
    const selected = slots.filter((s) => entry.slotIds.includes(s.id));
    if (!selected.length) {
      X("حداقل یک زنگ انتخاب کنید.");
      return;
    }
    const first = selected[0],
      last = selected.at(-1)!;
    if (
      slots.some(
        (s) =>
          s.startMinute >= first.startMinute &&
          s.endMinute <= last.endMinute &&
          !entry.slotIds.includes(s.id),
      )
    ) {
      X("زنگ‌های یک جلسه باید پیوسته انتخاب شوند.");
      return;
    }
    const issue = onApply({ ...entry }, choices);
    if (issue) X(issue);
  }
  const dirty =
    JSON.stringify(entry) !==
    JSON.stringify(
      cell.entry ?? {
        id: entry.id,
        classId: cell.classId,
        offeringId: "",
        spaceId: "",
        slotIds: [cell.slot.id],
        instructorIds: [],
        lessonKind: "theory",
        note: "",
      },
    );
  function requestClose() {
    if (dirty) F("close");
    else onClose();
  }
  return (
    <ModalSurface
      label="انتخاب درس و دبیر جلسه"
      className={`weekly-page weekly-cell-dialog ${plannerStyles.dialog}`}
      onRequestClose={requestClose}
    >
      <section className="weekly-cell-panel">
        <header>
          <div>
            <span className="weekly-eyebrow">
              {classes.find((c) => c.id === cell.classId)?.title} ·{" "}
              {weekdays.find((d) => d.id === cell.slot.weekday)?.title}
            </span>
            <h2 ref={heading} data-modal-heading tabIndex={-1}>
              {cell.entry ? "ویرایش جلسه" : "انتخاب درس و دبیر"}
            </h2>
            <p>
              {cell.slot.title} ·{" "}
              <bdi>
                {clock(cell.slot.startMinute)}–{clock(cell.slot.endMinute)}
              </bdi>
            </p>
          </div>
          <button
            type="button"
            className="secondary"
            onClick={requestClose}
            aria-label="بستن انتخاب درس و دبیر"
          >
            ×
          </button>
        </header>
        <div className="weekly-dialog-scroll">
          <fieldset disabled={!editable}>
            <AsyncRecordPicker<Choice>
              label="درس این خانه"
              endpoint={
                api +
                new URLSearchParams({
                  kind: "offerings",
                  yearId,
                  classId: cell.classId,
                  patternId: pattern.id,
                  periodId: pattern.periodId,
                })
              }
              value={entry.offeringId}
              selectedTitle={title(entry.offeringId)}
              disabled={!editable}
              onChange={(item) => {
                if (
                  entry.offeringId &&
                  entry.offeringId !== item.id &&
                  entry.instructorIds.length
                )
                  P(item);
                else chooseOffering(item);
              }}
            />
            {pending && (
              <div className="weekly-confirm" role="alert">
                <p>
                  با تغییر درس، دبیران قبلی پاک و فضای پیشنهادی درس جدید انتخاب
                  می‌شود.
                </p>
                <button type="button" onClick={() => chooseOffering(pending)}>
                  تغییر درس
                </button>
                <button
                  type="button"
                  className="secondary"
                  onClick={() => P(null)}
                >
                  انصراف
                </button>
              </div>
            )}
            <div className="weekly-panel-row">
              <label>
                نوع ساعت
                <select
                  value={entry.lessonKind}
                  onChange={(e) =>
                    E({
                      ...entry,
                      lessonKind: e.target.value as Entry["lessonKind"],
                    })
                  }
                >
                  <option value="theory">نظری</option>
                  <option value="practical">عملی</option>
                </select>
              </label>
              <div>
                <AsyncRecordPicker<Choice>
                  label="فضای برگزاری جلسه"
                  endpoint={
                    api + new URLSearchParams({ kind: "spaces", yearId })
                  }
                  value={entry.spaceId}
                  selectedTitle={
                    title(entry.spaceId) ||
                    all.find((x) => x.spaceId === entry.spaceId)?.spaceTitle
                  }
                  disabled={!editable}
                  onChange={(item) => {
                    C((v) => [item, ...v]);
                    E({ ...entry, spaceId: item.id });
                  }}
                />
              </div>
            </div>
            <div className="weekly-panel-section">
              <h3>زنگ‌های جلسه</h3>
              <p>
                برای کارگاه چندزنگی، زنگ‌های پیوسته را انتخاب کنید. استراحت جزو
                ساعت تدریس نیست.
              </p>
              <div className="weekly-slot-choices">
                {slots.map((s) => (
                  <label key={s.id}>
                    <input
                      type="checkbox"
                      checked={entry.slotIds.includes(s.id)}
                      onChange={() => toggleSlot(s)}
                    />
                    <span>
                      {s.title}
                      <small>
                        <bdi>
                          {clock(s.startMinute)}–{clock(s.endMinute)}
                        </bdi>
                      </small>
                    </span>
                  </label>
                ))}
              </div>
              <strong className="weekly-duration">
                {slots
                  .filter((s) => entry.slotIds.includes(s.id))
                  .reduce((n, s) => n + s.endMinute - s.startMinute, 0)
                  .toLocaleString("fa")}{" "}
                دقیقه تدریس
              </strong>
            </div>
            <div className="weekly-panel-section">
              <AsyncRecordPicker<Choice>
                key={entry.offeringId}
                label="افزودن دبیر جلسه"
                endpoint={
                  api +
                  new URLSearchParams({
                    kind: "instructors",
                    yearId,
                    offeringId: entry.offeringId,
                  })
                }
                value=""
                disabled={!editable || !entry.offeringId}
                onChange={(item) => {
                  C((v) => [item, ...v]);
                  if (!entry.instructorIds.includes(item.id))
                    E({
                      ...entry,
                      instructorIds: [...entry.instructorIds, item.id],
                    });
                }}
              />
              <div className="weekly-teachers">
                {entry.instructorIds.map((id) => (
                  <div key={id}>
                    <strong>{title(id) || "دبیر انتخاب‌شده"}</strong>
                    <button
                      type="button"
                      className="secondary"
                      onClick={() =>
                        E({
                          ...entry,
                          instructorIds: entry.instructorIds.filter(
                            (x) => x !== id,
                          ),
                        })
                      }
                      aria-label={"برداشتن دبیر " + title(id)}
                    >
                      برداشتن
                    </button>
                  </div>
                ))}
              </div>
              <p>
                صلاحیت، زمان آزاد هفتگی و سقف تدریس با بررسی طرح کنترل می‌شوند.
              </p>
            </div>
            <div className="weekly-note-field">
              <label htmlFor={noteId}>یادداشت جلسه</label>
              <textarea
                id={noteId}
                value={entry.note}
                maxLength={1000}
                onChange={(e) => E({ ...entry, note: e.target.value })}
              />
            </div>
          </fieldset>
          <TimeSuggestions center={center} planId={planId} value={plan} entry={entry} pattern={pattern} disabled={!editable} onApply={suggested=>onApply(suggested,choices)}/>
          {issues.length > 0 && (
            <div className="weekly-panel-issues">
              <h3>موانع آخرین بررسی</h3>
              <ul>
                {issues.map((x, i) => (
                  <li key={i}>{x.message}</li>
                ))}
              </ul>
            </div>
          )}
          {error && (
            <p role="alert" className="weekly-error">
              {error}
            </p>
          )}
          {confirm && (
            <div className="weekly-confirm" role="alert">
              <p>
                {confirm === "delete"
                  ? "این جلسه از جدول طرح برداشته شود؟ تغییر پس از ذخیره در تاریخچه ثبت می‌شود."
                  : confirm === "close"
                    ? "تغییرهای این جلسه هنوز در جدول اعمال نشده‌اند. فرم بسته شود؟"
                    : "برای کپی یا جابه‌جایی، فرم بسته می‌شود تا خانهٔ مقصد را انتخاب کنید. تغییرهای اعمال‌نشدهٔ فرم کنار گذاشته می‌شوند."}
              </p>
              <button
                type="button"
                onClick={() => {
                  if (confirm === "delete") onRemove(entry.id);
                  else if (confirm === "close") onClose();
                  else if (cell.entry)
                    onTransfer(
                      cell.entry,
                      confirm === "copy" ? "copy" : "move",
                    );
                }}
              >
                {confirm === "delete"
                  ? "برداشتن جلسه"
                  : confirm === "close"
                    ? "بستن بدون اعمال"
                    : "انتخاب خانهٔ مقصد"}
              </button>
              <button
                type="button"
                className="secondary"
                onClick={() => F(null)}
              >
                انصراف
              </button>
            </div>
          )}
        </div>
        <footer>
          {editable && !confirm && (
            <button type="button" onClick={apply}>
              اعمال در جدول
            </button>
          )}
          {cell.entry && editable && !confirm && (
            <div className="weekly-panel-actions">
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  if (dirty) F("copy");
                  else if (cell.entry) onTransfer(cell.entry, "copy");
                }}
              >
                کپی به خانهٔ دیگر
              </button>
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  if (dirty) F("move");
                  else if (cell.entry) onTransfer(cell.entry, "move");
                }}
              >
                جابه‌جایی
              </button>
              <button
                type="button"
                className="secondary"
                onClick={() => F("delete")}
              >
                برداشتن از جدول
              </button>
            </div>
          )}
          <p>اعمال در جدول موقت است؛ برای ثبت نهایی، کل طرح را ذخیره کنید.</p>
        </footer>
      </section>
    </ModalSurface>
  );
}
