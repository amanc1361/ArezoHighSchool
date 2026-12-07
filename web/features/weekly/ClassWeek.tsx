import type { ReactNode } from "react";
import { weekdays, clock, type Pattern, type Choice, type Slot } from "./types";

/** Days form columns; each row is one teaching bell, with actual times in cells. */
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
  const week = weekdays.map((day) => {
    const slots = pattern.slots
      .filter((slot) => slot.shiftId === shiftId && slot.weekday === day.id)
      .sort((a, b) => a.startMinute - b.startMinute);
    return {
      ...day,
      lessons: slots.filter((slot) => slot.kind !== "break"),
      breaks: slots.filter((slot) => slot.kind === "break"),
    };
  });
  const days = week.filter((day) => day.lessons.length);
  const offDays = week.filter((day) => !day.lessons.length);
  const bells = Math.max(0, ...days.map((day) => day.lessons.length));
  return (
    <>
      <colgroup>
        <col className="weekly-bell-column" />
        {days.map((day) => (
          <col key={day.id} />
        ))}
      </colgroup>
      <thead>
        <tr>
          <th scope="col">زنگ</th>
          {days.map((day) => (
            <th scope="col" key={day.id}>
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
          ))}
        </tr>
      </thead>
      <tbody>
        {bells ? (
          Array.from({ length: bells }, (_, index) => (
            <tr key={index}>
              <th scope="row">
                <span className="weekly-bell-number">
                  {(index + 1).toLocaleString("fa")}
                </span>
              </th>
              {days.map((day) => {
                const slot = day.lessons[index];
                return slot && schoolClass ? (
                  renderCell(schoolClass, slot)
                ) : (
                  <td className="weekly-day-off" key={day.id}>
                    {slot ? "کلاس را انتخاب کنید" : "بدون زنگ"}
                  </td>
                );
              })}
            </tr>
          ))
        ) : (
          <tr>
            <td className="weekly-day-off">
              برای این شیفت زنگ آموزشی تعریف نشده است.
            </td>
          </tr>
        )}
      </tbody>
      {offDays.length > 0 && (
        <tfoot>
          <tr>
            <td colSpan={days.length + 1} className="weekly-off-summary">
              روزهای بدون زنگ آموزشی:{" "}
              {offDays.map((day) => day.title).join("، ")}
            </td>
          </tr>
        </tfoot>
      )}
    </>
  );
}
