import type { ReactNode } from "react";
import { weekdays, clock, type Pattern, type Choice, type Slot } from "./types";

/** Breaks belong to the day summary, rather than taking up a lesson column. */
export function ClassWeek({
  pattern,
  shiftId,
  schoolClass,
  renderCell,
}: {
  pattern: Pattern;
  shiftId: string;
  schoolClass?: Choice;
  renderCell: (schoolClass: Choice, slot: Slot) => ReactNode;
}) {
  const days = weekdays.map((day) => {
    const slots = pattern.slots
      .filter((slot) => slot.shiftId === shiftId && slot.weekday === day.id)
      .sort((a, b) => a.startMinute - b.startMinute);
    return {
      ...day,
      lessons: slots.filter((slot) => slot.kind !== "break"),
      breaks: slots.filter((slot) => slot.kind === "break"),
    };
  });
  const columns = Math.max(1, ...days.map((day) => day.lessons.length));

  return (
    <>
      <colgroup>
        <col className="weekly-day-column" />
        {Array.from({ length: columns }, (_, index) => (
          <col key={index} />
        ))}
      </colgroup>
      <thead>
        <tr>
          <th scope="col">روز هفته</th>
          {Array.from({ length: columns }, (_, index) => (
            <th scope="col" key={index}>
              زنگ {(index + 1).toLocaleString("fa")}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {days.map((day) => (
          <tr key={day.id}>
            <th scope="row">
              <span className="weekly-day-name">{day.title}</span>
              {day.breaks.map((rest) => (
                <span className="weekly-day-break" key={rest.id}>
                  <span>{rest.title}</span>
                  <bdi>
                    {clock(rest.startMinute)}–{clock(rest.endMinute)}
                  </bdi>
                </span>
              ))}
            </th>
            {!day.lessons.length ? (
              <td colSpan={columns} className="weekly-day-off">
                بدون زنگ آموزشی
              </td>
            ) : (
              <>
                {day.lessons.map((slot) =>
                  schoolClass ? (
                    renderCell(schoolClass, slot)
                  ) : (
                    <td key={slot.id} className="weekly-day-off">
                      ابتدا کلاس را انتخاب کنید
                    </td>
                  ),
                )}
                {day.lessons.length < columns && (
                  <td
                    colSpan={columns - day.lessons.length}
                    className="weekly-day-off"
                  >
                    —
                  </td>
                )}
              </>
            )}
          </tr>
        ))}
      </tbody>
    </>
  );
}
