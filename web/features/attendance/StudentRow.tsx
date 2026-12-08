import { statuses, statusTitle, type Student, type Mark } from "./types";
import styles from "./register.module.css";

export function StudentRow({
  student,
  number,
  editable,
  readOnly,
  duration,
  onChange,
}: {
  student: Student;
  number: number;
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
      </div>
      {readOnly ? (
        <span className={styles.readonly}>
          {statusTitle(student.status)}
          {student.status === "late" &&
            ` · ${student.lateMinutes.toLocaleString("fa")} دقیقه`}
        </span>
      ) : (
        <label className={styles.status}>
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
