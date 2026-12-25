import { QuickStatus } from "../../attendance/QuickStatus";
import { statuses, type Mark } from "../../attendance/types";
import type { Edit } from "./model";
import styles from "./register.module.css";

export function AttendanceControl({ value, name, disabled, duration, onChange }: {
  value: Edit; name: string; disabled: boolean; duration: number; onChange: (patch: Partial<Edit>) => void;
}) {
  return <div className={styles.attendanceControl}>
    <QuickStatus name={name} value={value.status} disabled={disabled}
      choose={(status) => onChange({ status, value: status === "late" ? (value.status === "late" ? value.value : "1") : "0" })} />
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
