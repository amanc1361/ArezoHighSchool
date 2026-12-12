"use client";
import { SchoolWeek } from "./SchoolWeek";
import { ClassWeek, ClassWeekNote } from "./ClassWeek";
import styles from "./schedule-matrix.module.css";
import { useRef, type CSSProperties, type KeyboardEvent } from "react";
import {
  weekdays,
  clock,
  type Pattern,
  type Entry,
  type Choice,
  type Slot,
  type Report,
  type ViewMode,
} from "./types";
export type Cell = { classId: string; slot: Slot; entry?: Entry };
export function WeeklyGrid({
  pattern,
  entries,
  classes,
  offerings,
  instructors,
  spaces,
  shiftId,
  classId,
  mode,
  day,
  report,
  selected,
  onSelect,
  onDrop,
  editable,
}: {
  pattern: Pattern;
  entries: Entry[];
  classes: Choice[];
  offerings: Choice[];
  instructors: Choice[];
  spaces: Choice[];
  shiftId: string;
  classId: string;
  mode: ViewMode;
  day: number;
  report: Report | null;
  selected: Cell | null;
  onSelect: (cell: Cell) => void;
  onDrop: (entryId: string, cell: Cell) => void;
  editable: boolean;
}) {
  const wrapper = useRef<HTMLDivElement>(null),
    selectedClass = classes.find((c) => c.id === classId),
    classRows =
      mode !== "class" ? classes : selectedClass ? [selectedClass] : [];
  const activeDay = pattern.slots.some(
    (slot) =>
      slot.shiftId === shiftId &&
      slot.weekday === day &&
      slot.kind === "teaching",
  )
    ? day
    : (weekdays.find((item) =>
        pattern.slots.some(
          (slot) =>
            slot.shiftId === shiftId &&
            slot.weekday === item.id &&
            slot.kind === "teaching",
        ),
      )?.id ?? day);
  const offering = (id: string) =>
      offerings.find((x) => x.id === id)?.title || "ارائهٔ انتخاب‌شده",
    teacher = (id: string) =>
      instructors.find((x) => x.id === id)?.title || "دبیر انتخاب‌شده";
  function keyboard(e: KeyboardEvent<HTMLButtonElement>) {
    if (
      ![
        "ArrowLeft",
        "ArrowRight",
        "ArrowUp",
        "ArrowDown",
        "Home",
        "End",
      ].includes(e.key)
    )
      return;
    const buttons = Array.from(
        wrapper.current?.querySelectorAll<HTMLButtonElement>(
          "button[data-cell]",
        ) || [],
      ).filter((button) => button.getClientRects().length > 0),
      current = buttons.indexOf(e.currentTarget),
      row = e.currentTarget.closest("tr"),
      rowButtons = Array.from(
        row?.querySelectorAll<HTMLButtonElement>("button[data-cell]") || [],
      ).filter((button) => button.getClientRects().length > 0);
    let target: HTMLButtonElement | undefined;
    if (e.key === "Home") target = rowButtons[0];
    else if (e.key === "End") target = rowButtons.at(-1);
    else if (e.key === "ArrowLeft" || e.key === "ArrowRight")
      target = buttons[current + (e.key === "ArrowLeft" ? 1 : -1)];
    else {
      const rows = Array.from(
          wrapper.current?.querySelectorAll("tbody tr") || [],
        ),
        index = rows.indexOf(row!) + (e.key === "ArrowDown" ? 1 : -1);
      target = Array.from(
        rows[index]?.querySelectorAll<HTMLButtonElement>("button[data-cell]") ||
          [],
      ).filter((button) => button.getClientRects().length > 0)[
        rowButtons.indexOf(e.currentTarget)
      ];
    }
    if (target) {
      e.preventDefault();
      target.focus();
    }
  }
  function cell(cl: Choice, slot: Slot) {
    const entry = entries.find(
        (x) => x.classId === cl.id && x.slotIds.includes(slot.id),
      ),
      cell = { classId: cl.id, slot, entry },
      issues = report?.blockers.filter((x) => x.entryId === entry?.id) || [],
      isSelected = selected?.classId === cl.id && selected?.slot.id === slot.id;
    return (
      <td
        key={slot.id}
        className="weekly-lesson-slot"
        data-day-current={slot.weekday === activeDay}
      >
        <button
          type="button"
          data-cell
          data-weekly-entry={entry?.id}
          aria-pressed={isSelected}
          className={
            "weekly-cell " +
            (entry ? "has-entry " : "") +
            (issues.length ? "has-conflict " : "")
          }
          draggable={editable && !!entry}
          onDragStart={(e) => {
            if (entry)
              e.dataTransfer.setData("application/x-arezo-weekly", entry.id);
          }}
          onDragOver={(e) => {
            if (editable) e.preventDefault();
          }}
          onDrop={(e) => {
            e.preventDefault();
            const id = e.dataTransfer.getData("application/x-arezo-weekly");
            if (id && editable) onDrop(id, cell);
          }}
          onKeyDown={keyboard}
          onClick={() => onSelect(cell)}
          aria-label={
            (entry
              ? editable
                ? "ویرایش جلسه، "
                : "مشاهدهٔ جلسه، "
              : "انتخاب درس و دبیر، ") +
            cl.title +
            "، " +
            weekdays.find((d) => d.id === slot.weekday)?.title +
            "، " +
            slot.title +
            "، " +
            clock(slot.startMinute) +
            (entry ? "، " + offering(entry.offeringId) : "، افزودن درس")
          }
        >
          <span className="weekly-cell-time">
            <bdi>
              {clock(slot.startMinute)}–{clock(slot.endMinute)}
            </bdi>
            <span className="weekly-cell-edit" aria-hidden="true">
              {entry ? (editable ? "ویرایش" : "مشاهده") : "افزودن"}
            </span>
          </span>
          {entry ? (
            <>
              <strong>{offering(entry.offeringId)}</strong>
              <span className="weekly-cell-person">
                <small>دبیر</small>
                {entry.instructorIds.map(teacher).join("، ")}
              </span>
              <small className="weekly-cell-room">
                {spaces.find((x) => x.id === entry.spaceId)?.title ||
                  "فضای انتخاب‌شده"}
              </small>
              {entry.slotIds.length > 1 && (
                <small>
                  جلسهٔ {entry.slotIds.length.toLocaleString("fa")} زنگی
                </small>
              )}
              {issues.length > 0 && (
                <em>⚠ {issues.length.toLocaleString("fa")} مانع</em>
              )}
            </>
          ) : (
            <span className="weekly-cell-empty">+ انتخاب درس و دبیر</span>
          )}
        </button>
      </td>
    );
  }
  return (
    <div
      ref={wrapper}
      className={`weekly-grid-wrap ${styles.matrix}`}
      tabIndex={0}
      role="region"
      aria-label={
        mode === "full"
          ? "جدول کامل مدرسه"
          : mode === "class"
            ? "جدول برنامهٔ کلاس"
            : "جدول برنامهٔ مدرسه"
      }
    >
      <table
        style={
          mode === "class"
            ? ({
                "--weekly-matrix-min":
                  Math.max(
                    640,
                    64 +
                      190 *
                        weekdays.filter((d) =>
                          pattern.slots.some(
                            (s) =>
                              s.shiftId === shiftId &&
                              s.weekday === d.id &&
                              s.kind !== "break",
                          ),
                        ).length,
                  ) + "px",
              } as CSSProperties)
            : undefined
        }
        className={
          "weekly-grid" +
          (mode === "full"
            ? " weekly-full-grid"
            : mode === "class"
              ? " weekly-class-grid"
              : " weekly-school-grid")
        }
      >
        <caption>
          {mode === "full"
            ? "برنامهٔ کامل مدرسه · همهٔ کلاس‌ها، روزها و شیفت‌ها"
            : mode === "class"
              ? "برنامهٔ هفتگی " + (selectedClass?.title || "کلاس")
              : "برنامهٔ " +
                weekdays.find((d) => d.id === day)?.title +
                " · همهٔ کلاس‌های طرح"}
        </caption>
        {mode === "full" ? (
          <SchoolWeek pattern={pattern} classes={classes} renderCell={cell} />
        ) : mode === "class" ? (
          <ClassWeek
            pattern={pattern}
            shiftId={shiftId}
            selectedDay={activeDay}
            schoolClass={selectedClass}
            renderCell={cell}
          />
        ) : (
          <>
            <thead>
              <tr>
                <th scope="col">کلاس</th>
                {pattern.slots
                  .filter((s) => s.shiftId === shiftId && s.weekday === day)
                  .sort((a, b) => a.startMinute - b.startMinute)
                  .map((s) => (
                    <th key={s.id} scope="col">
                      {s.title}
                      <bdi>
                        {clock(s.startMinute)}–{clock(s.endMinute)}
                      </bdi>
                    </th>
                  ))}
              </tr>
            </thead>
            <tbody>
              {classRows.map((cl) => (
                <tr key={cl.id}>
                  <th scope="row">{cl.title}</th>
                  {pattern.slots
                    .filter((s) => s.shiftId === shiftId && s.weekday === day)
                    .sort((a, b) => a.startMinute - b.startMinute)
                    .map((s) =>
                      s.kind === "break" ? (
                        <td className="weekly-rest" key={s.id}>
                          استراحت
                        </td>
                      ) : (
                        cell(cl, s)
                      ),
                    )}
                </tr>
              ))}
            </tbody>
          </>
        )}
      </table>
      {mode === "class" && (
        <ClassWeekNote pattern={pattern} shiftId={shiftId} />
      )}
      {mode === "school" &&
        !pattern.slots.some(
          (slot) =>
            slot.shiftId === shiftId &&
            slot.weekday === day &&
            slot.kind === "teaching",
        ) && (
          <div className="weekly-empty">
            برای این روز و شیفت، زنگ آموزشی تعریف نشده است. روز یا شیفت دیگری
            انتخاب کنید.
          </div>
        )}
      {!classRows.length && (
        <div className="weekly-empty">ابتدا کلاس‌های طرح را اضافه کنید.</div>
      )}
    </div>
  );
}
