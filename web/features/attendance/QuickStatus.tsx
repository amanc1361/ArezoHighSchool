import { statuses, type Mark } from "./types";
import "./teacher-register.css";

const choices = statuses.filter(({ value }) => ["present", "absent", "late", "excused"].includes(value));

export function QuickStatus({ name, value, disabled, choose }: {
  name: string;
  value: string;
  disabled: boolean;
  choose: (status: Mark["status"]) => void;
}) {
  return <div className="teacher-status" role="group" aria-label={"ثبت سریع حضور " + name}>
    {choices.map((item) => <button key={item.value} type="button" disabled={disabled}
      aria-pressed={value === item.value} onClick={() => choose(item.value)}>
      {item.value === "late" ? "تأخیر" : item.value === "excused" ? "موجه" : item.title}
    </button>)}
  </div>;
}
