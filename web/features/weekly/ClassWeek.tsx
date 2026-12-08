import type { ReactNode } from "react";
import { weekdays, clock, type Pattern, type Choice, type Slot } from "./types";

/** Days form columns; each row is one teaching bell, with actual times in cells. */
export function ClassWeek({
  pattern,
  shiftId,
  schoolClass,
  selectedDay,
  renderCell,
}: {
  pattern: Pattern;
  shiftId: string;
  schoolClass?: Choice;
  selectedDay: number;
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
  const commonBreaks =
    days.length &&
    days.every(
      (day) =>
        JSON.stringify(
          day.breaks.map((rest) => [
            rest.title,
            rest.startMinute,
            rest.endMinute,
          ]),
        ) ===
        JSON.stringify(
          days[0].breaks.map((rest) => [
            rest.title,
            rest.startMinute,
            rest.endMinute,
          ]),
        ),
    )
      ? days[0].breaks
      : [];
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
            <th
              scope="col"
              key={day.id}
              data-day-current={day.id === selectedDay}
            >
              <span className="weekly-day-name">{day.title}</span>
              {(!commonBreaks.length ? day.breaks : []).map((rest) => (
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
                  <td
                    className="weekly-day-off"
                    key={day.id}
                    data-day-current={day.id === selectedDay}
                  >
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
    </>
  );
}

export function ClassWeekNote({
  pattern,
  shiftId,
}: {
  pattern: Pattern;
  shiftId: string;
}) {
  const days = weekdays.map((day) => ({
    ...day,
    slots: pattern.slots
      .filter((slot) => slot.shiftId === shiftId && slot.weekday === day.id)
      .sort((a, b) => a.startMinute - b.startMinute),
  }));
  const active = days.filter((day) =>
    day.slots.some((slot) => slot.kind === "teaching"),
  );
  const off = days.filter(
    (day) => !day.slots.some((slot) => slot.kind === "teaching"),
  );
  const breaks = active.length
    ? active[0].slots.filter((slot) => slot.kind === "break")
    : [];
  const common =
    breaks.length > 0 &&
    active.every(
      (day) =>
        JSON.stringify(
          day.slots
            .filter((slot) => slot.kind === "break")
            .map((slot) => [slot.title, slot.startMinute, slot.endMinute]),
        ) ===
        JSON.stringify(
          breaks.map((slot) => [slot.title, slot.startMinute, slot.endMinute]),
        ),
    );
  return (
    <div className="weekly-schedule-note">
      {common &&
        breaks.map((rest) => (
          <span key={rest.id}>
            {rest.title}:{" "}
            <bdi>
              {clock(rest.startMinute)}–{clock(rest.endMinute)}
            </bdi>
          </span>
        ))}
      {off.length > 0 && (
        <span>
          روزهای بدون زنگ آموزشی: {off.map((day) => day.title).join("، ")}
        </span>
      )}
    </div>
  );
}
