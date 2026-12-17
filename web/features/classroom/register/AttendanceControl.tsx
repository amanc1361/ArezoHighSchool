import { statuses, type Mark } from "../../attendance/types";
import type { Edit } from "./model";
import styles from "./register.module.css";

export function AttendanceControl({ value, name, disabled, duration, onChange }: {
  value: Edit; name: string; disabled: boolean; duration: number; onChange: (patch: Partial<Edit>) => void;
}) {
  return <div className={styles.attendanceControl}>
    <div className={styles.statusChoices} role="group" aria-label={"حضور " + name}>
      {statuses.filter((s) => ["present", "absent", "late"].includes(s.value)).map((s) => <button
        key={s.value} type="button" disabled={disabled} aria-pressed={value.status === s.value}
        onClick={() => onChange({ status: s.value, value: s.value === "late" ? (value.status === "late" ? value.value : "1") : "0" })}
      >{s.value === "late" ? "تأخیر" : s.title}</button>)}
    </div>
    {value.status === "late" && <label className={styles.late}>دقیقه
      <input aria-label={"دقایق تأخیر " + name} type="number" inputMode="numeric" min={1} max={duration} value={value.value} disabled={disabled} onChange={(e) => onChange({ value: e.target.value })} />
    </label>}
    <details className={styles.more}>
      <summary>{value.status === "excused" ? "غیبت موجه" : value.note ? "یادداشت دارد" : "بیشتر"}</summary>
      <label>وضعیت
        <select value={value.status} aria-label={"وضعیت " + name} disabled={disabled} onChange={(e) => onChange({ status: e.target.value as Mark["status"], value: e.target.value === "late" ? "1" : "0" })}>
          {statuses.map((s) => <option key={s.value} value={s.value}>{s.title}</option>)}
        </select>
      </label>
      <label>یادداشت<input aria-label={"یادداشت " + name} maxLength={500} value={value.note} disabled={disabled} onChange={(e) => onChange({ note: e.target.value })} /></label>
    </details>
  </div>;
}
