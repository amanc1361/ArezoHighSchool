import type { ReactNode } from "react";
import { weekdays, clock, type Pattern, type Slot, type Choice } from "./types";
// One matrix for the complete plan. Each day owns its actual shifts and bells;
// differing day lengths never borrow a neighbouring day's column labels.
export function SchoolWeek({
  pattern,
  classes,
  renderCell,
}: {
  pattern: Pattern;
  classes: Choice[];
  renderCell: (cl: Choice, slot: Slot) => ReactNode;
}) {
  const days = weekdays.map((day) => ({
    ...day,
    slots: pattern.shifts.flatMap((shift) =>
      pattern.slots
        .filter((s) => s.weekday === day.id && s.shiftId === shift.id)
        .sort((a, b) => a.startMinute - b.startMinute),
    ),
  }));
  return (
    <>
      <thead>
        <tr className="weekly-day-headings">
          <th scope="col" rowSpan={2}>
            کلاس / روز و زنگ
          </th>
          {days.map((day) => (
            <th
              key={day.id}
              scope="colgroup"
              colSpan={Math.max(1, day.slots.length)}
            >
              {day.title}
            </th>
          ))}
        </tr>
        <tr className="weekly-bell-headings">
          {days.flatMap((day) =>
            day.slots.length ? (
              day.slots.map((slot) => (
                <th key={slot.id} scope="col">
                  <span>
                    {pattern.shifts.find((s) => s.id === slot.shiftId)?.title}
                  </span>
                  <strong>{slot.title}</strong>
                  <bdi>
                    {clock(slot.startMinute)}–{clock(slot.endMinute)}
                  </bdi>
                  {slot.kind === "break" && <small>استراحت</small>}
                </th>
              ))
            ) : (
              <th key={"off-" + day.id} scope="col">
                بدون زنگ
              </th>
            ),
          )}
        </tr>
      </thead>
      <tbody>
        {classes.map((cl) => (
          <tr key={cl.id}>
            <th scope="row">{cl.title}</th>
            {days.flatMap((day) =>
              day.slots.length ? (
                day.slots.map((slot) =>
                  slot.kind === "break" ? (
                    <td key={slot.id} className="weekly-rest">
                      <strong>{slot.title}</strong>
                      <small>استراحت</small>
                    </td>
                  ) : (
                    renderCell(cl, slot)
                  ),
                )
              ) : (
                <td key={"off-" + day.id} className="weekly-day-off">
                  بدون زنگ
                </td>
              ),
            )}
          </tr>
        ))}
      </tbody>
    </>
  );
}
