"use client";
import { AsyncRecordPicker } from "../../components/forms/AsyncRecordPicker";
import { normalizeDigits } from "../../lib/locale";
import type { Definition, StockItem } from "./types";
export function StockEditor({
  center,
  value,
  onChange,
  label = "افزودن تجهیز",
}: {
  center: string;
  value: StockItem[];
  onChange: (v: StockItem[]) => void;
  label?: string;
}) {
  return (
    <div className="planning-stock">
      <AsyncRecordPicker<Definition>
        endpoint={
          "/api/centers/" +
          encodeURIComponent(center) +
          "/education/resource-definitions?kind=equipment"
        }
        label={label}
        value=""
        onChange={(item) => {
          if (!value.some((x) => x.id === item.id))
            onChange([
              ...value,
              { id: item.id, title: item.title, quantity: 1 },
            ]);
        }}
      />
      {value.map((item) => (
        <div className="planning-stock-item" key={item.id}>
          <strong>{item.title}</strong>
          <label>
            تعداد
            <input
              required
              inputMode="numeric"
              aria-label={"تعداد " + item.title}
              value={item.quantity || ""}
              onChange={(e) =>
                onChange(
                  value.map((x) =>
                    x.id === item.id
                      ? {
                          ...x,
                          quantity:
                            Number(normalizeDigits(e.target.value)) || 0,
                        }
                      : x,
                  ),
                )
              }
            />
          </label>
          <button
            type="button"
            className="planning-remove"
            aria-label={"حذف تجهیز " + item.title}
            onClick={() => onChange(value.filter((x) => x.id !== item.id))}
          >
            ×
          </button>
        </div>
      ))}
      {!value.length && (
        <p className="planning-help">تجهیزی انتخاب نشده است.</p>
      )}
    </div>
  );
}
