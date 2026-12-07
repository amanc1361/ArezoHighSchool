import { slotWindow, type Input, type Pattern, type Entry } from "./types";
import type { Cell } from "./Grid";
// Compute a destination without mutating the plan. Confirmation and persistence
// belong to the editor; this rule is also used by drag and keyboard actions.
export function transferSlots(
  source: Entry,
  target: Cell,
  kind: "copy" | "move",
  pattern: Pattern,
  value: Input,
): { slotIds: string[] } | { error: string } {
  if (target.classId !== source.classId)
    return {
      error:
        "برای انتقال بین کلاس‌ها باید ارائهٔ مربوط به کلاس مقصد را جداگانه انتخاب کنید.",
    };
  const window = slotWindow(source, pattern),
    teaching = pattern.slots
      .filter(
        (s) =>
          s.shiftId === target.slot.shiftId &&
          s.weekday === target.slot.weekday &&
          s.kind === "teaching",
      )
      .sort((a, b) => a.startMinute - b.startMinute),
    start = teaching.findIndex((s) => s.id === target.slot.id),
    targetSlots = teaching.slice(start, start + source.slotIds.length);
  if (
    start < 0 ||
    targetSlots.length !== source.slotIds.length ||
    targetSlots.reduce((n, s) => n + s.endMinute - s.startMinute, 0) !==
      window.minutes
  )
    return {
      error:
        "تعداد و مدت زنگ‌های مقصد با جلسه برابر نیست؛ خانهٔ دیگری انتخاب کنید.",
    };
  const end = targetSlots.at(-1)!.endMinute;
  let cursor = target.slot.startMinute;
  for (const slot of pattern.slots
    .filter(
      (s) =>
        s.shiftId === target.slot.shiftId &&
        s.weekday === target.slot.weekday &&
        s.startMinute >= target.slot.startMinute &&
        s.endMinute <= end,
    )
    .sort((a, b) => a.startMinute - b.startMinute)) {
    if (slot.startMinute !== cursor)
      return { error: "در مقصد فاصلهٔ زمانی تعریف‌نشده وجود دارد." };
    cursor = slot.endMinute;
  }
  const ids = targetSlots.map((s) => s.id);
  if (
    value.entries.some(
      (x) =>
        x.id !== source.id &&
        x.classId === source.classId &&
        x.slotIds.some((id) => ids.includes(id)),
    ) ||
    (kind === "copy" && source.slotIds.some((id) => ids.includes(id)))
  )
    return { error: "خانهٔ مقصد اشغال است؛ جلسه‌ای جایگزین نمی‌شود." };
  return { slotIds: ids };
}
