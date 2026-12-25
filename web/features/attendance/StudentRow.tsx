import { statuses, statusTitle, type Student, type Mark } from "./types";
import styles from "./register.module.css";

export function StudentRow({
  student,
  number,
  selected,
  onSelect,
  editable,
  readOnly,
  duration,
  onChange,
}: {
  student: Student;
  number: number;
  selected: boolean;
  onSelect: (checked: boolean) => void;
  editable: boolean;
  readOnly: boolean;
  duration: number;
  onChange: (patch: Partial<Mark>) => void;
}) {
  return (
    <li className={styles.student}>
      <div className={styles.name}>
        <span aria-hidden="true">{number.toLocaleString("fa")}</span>
        <strong>{student.name}</strong>
        {!readOnly && <input type="checkbox" aria-label={"انتخاب " + student.name} checked={selected} disabled={!editable} onChange={(e) => onSelect(e.target.checked)} />}
      </div>
      {readOnly ? (
        <span className={styles.readonly}>
          {statusTitle(student.status)}
          {student.status === "late" &&
            ` · ${student.lateMinutes.toLocaleString("fa")} دقیقه`}
        </span>
      ) : (
        <div className={styles.status}>
          <div className={styles.quickStatus} role="group" aria-label={"ثبت سریع حضور " + student.name}>
            {statuses.filter((s) => ["present", "absent", "late"].includes(s.value)).map((s) => <button key={s.value} type="button" disabled={!editable} aria-pressed={student.status === s.value}
              onClick={() => onChange({ status: s.value, lateMinutes: s.value === "late" ? (student.status === "late" ? student.lateMinutes : 1) : 0 })}>{s.value === "late" ? "تأخیر" : s.title}</button>)}
          </div>
        <label>
          <span>وضعیت {student.name}</span>
          <select
            value={student.status}
            disabled={!editable}
            onChange={(e) =>
              onChange({
                status: e.target.value as Mark["status"],
                lateMinutes: e.target.value === "late" ? 1 : 0,
              })
            }
          >
            {statuses.map((status) => (
              <option key={status.value} value={status.value}>
                {status.title}
              </option>
            ))}
          </select>
        </label>
        </div>
      )}
      {!readOnly && student.status === "late" && (
        <label className={styles.late}>
          دقایق تأخیر {student.name}
          <input
            type="number"
            inputMode="numeric"
            required
            min={1}
            max={duration}
            step={1}
            value={student.lateMinutes}
            disabled={!editable}
            onChange={(e) => onChange({ lateMinutes: Number(e.target.value) })}
          />
        </label>
      )}
      {(!readOnly || student.note) && (
        <details className={styles.note}>
          <summary>یادداشت {student.note ? "ثبت‌شده" : "اختیاری"}</summary>
          {readOnly ? (
            <p>{student.note}</p>
          ) : (
            <label>
              یادداشت {student.name}
              <textarea
                value={student.note}
                maxLength={500}
                disabled={!editable}
                onChange={(e) => onChange({ note: e.target.value })}
              />
            </label>
          )}
        </details>
      )}
    </li>
  );
}
