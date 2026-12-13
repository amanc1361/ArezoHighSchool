import { useState } from "react";
import styles from "./notifications.module.css";

export function TemplateField({
  name,
  label,
  value,
  limit,
  onChange,
}: {
  name: "title" | "body" | "sms";
  label: string;
  value: string;
  limit: number;
  onChange: (value: string) => void;
}) {
  const id = "notice-" + name;
  const [warning, setWarning] = useState("");
  const props = {
    id,
    name,
    value,
    required: true,
    maxLength: limit,
    "aria-describedby": id + "-count",
    onChange: (
      event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
    ) => {
      setWarning("");
      onChange(event.target.value);
    },
  };
  function insert(token: string) {
    const field = document.getElementById(id) as
      HTMLInputElement | HTMLTextAreaElement;
    const start = field.selectionStart ?? value.length;
    const end = field.selectionEnd ?? start;
    const next = value.slice(0, start) + token + value.slice(end);
    if (next.length > limit) {
      setWarning("برای درج متغیر، بخشی از متن را کوتاه کنید.");
      return;
    }
    setWarning("");
    onChange(next);
    requestAnimationFrame(() => {
      field.focus();
      field.setSelectionRange(start + token.length, start + token.length);
    });
  }
  return (
    <div className={styles.template}>
      <div>
        <label htmlFor={id}>{label}</label>
        <select
          aria-label={"درج متغیر در " + label}
          value=""
          onChange={(event) => insert(event.target.value)}
        >
          <option value="" disabled>
            درج متغیر
          </option>
          <option value="{event}">نام رویداد</option>
          <option value="{center}">نام مرکز</option>
          <option value="{date}">زمان رویداد (میلادی)</option>
        </select>
      </div>
      {name === "title" ? (
        <input {...props} />
      ) : (
        <textarea {...props} rows={3} />
      )}
      <small id={id + "-count"} className={styles.muted}>
        {Array.from(value).length.toLocaleString("fa-IR")} از{" "}
        {limit.toLocaleString("fa-IR")} نویسه
      </small>
      {warning && <p role="alert">{warning}</p>}
    </div>
  );
}
