import { QuickStatus } from "./QuickStatus";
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
    <li className={styles.student} data-status={student.status}>
      <div className={styles.name}>
        <span aria-hidden="true" className="attendance-avatar">{student.name.charAt(0)}</span>
        <span className="attendance-student-name"><strong>{student.name}</strong><small>شمارهٔ {number.toLocaleString("fa")}</small></span>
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
          <QuickStatus name={student.name} value={student.status} disabled={!editable}
            choose={(status) => onChange({ status, lateMinutes: status === "late" ? (student.status === "late" ? student.lateMinutes : 1) : 0 })} />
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
          دقیقه
          <input
            aria-label={"دقایق تأخیر " + student.name}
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
          <summary aria-label={"یادداشت " + student.name}>{student.note ? "دارای یادداشت" : "یادداشت"}</summary>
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
