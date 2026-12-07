"use client";
import { clock, type BellSlot } from "./types";
const parseClock = (v: string) => {
  if (!v) return -1;
  const [h, m] = v.split(":").map(Number);
  return h * 60 + m;
};

export function SlotRow({
  slot: s,
  index,
  onChange,
  onRemove,
}: {
  slot: BellSlot;
  index: number;
  onChange: (patch: Partial<BellSlot>) => void;
  onRemove: () => void;
}) {
  return (
    <article
      className={"bell-slot-row " + (s.kind === "break" ? "bell-break" : "")}
    >
      <header>
        <span>
          {s.kind === "break" ? "استراحت" : "تدریس"} ·{" "}
          {(index + 1).toLocaleString("fa")}
        </span>
        <button
          type="button"
          className="bell-remove"
          aria-label={"حذف " + s.title}
          onClick={onRemove}
        >
          حذف
        </button>
      </header>
      <div className="bell-slot-fields">
        <label>
          عنوان بازه
          <input
            required
            maxLength={80}
            value={s.title}
            onChange={(e) => onChange({ title: e.target.value })}
          />
        </label>
        <label>
          نوع بازه
          <select
            value={s.kind}
            onChange={(e) =>
              onChange({
                kind: e.target.value as BellSlot["kind"],
              })
            }
          >
            <option value="teaching">تدریس</option>
            <option value="break">استراحت</option>
          </select>
        </label>
        <label>
          از ساعت
          <input
            type="time"
            required
            value={s.startMinute < 0 ? "" : clock(s.startMinute)}
            onChange={(e) =>
              onChange({
                startMinute: parseClock(e.target.value),
              })
            }
          />
        </label>
        <label>
          تا ساعت
          <input
            type="time"
            required
            disabled={s.endMinute === 1440}
            value={
              s.endMinute === 1440
                ? ""
                : s.endMinute < 0
                  ? ""
                  : clock(s.endMinute)
            }
            onChange={(e) =>
              onChange({
                endMinute: parseClock(e.target.value),
              })
            }
          />
        </label>
      </div>
      <footer>
        <label className="bell-checkbox">
          <input
            type="checkbox"
            checked={s.endMinute === 1440}
            onChange={(e) =>
              onChange({
                endMinute: e.target.checked ? 1440 : -1,
              })
            }
          />
          پایان در نیمه‌شب (۲۴:۰۰)
        </label>
        <small>
          {s.endMinute > s.startMinute
            ? (s.endMinute - s.startMinute).toLocaleString("fa") + " دقیقه"
            : "ساعت نامعتبر"}
        </small>
      </footer>
    </article>
  );
}
