"use client";
import { useId, useState } from "react";

export function PasswordInput({ name, label, autoComplete = "new-password" }: { name: string; label: string; autoComplete?: string }) {
  const id = useId();
  const [visible, setVisible] = useState(false);
  return <div className="password-control">
    <label htmlFor={id}>{label}</label>
    <div className="password-control-field">
      <input id={id} name={name} type={visible ? "text" : "password"} dir="ltr" autoComplete={autoComplete} minLength={name === "currentPassword" ? undefined : 8} maxLength={72} required />
      <button type="button" className="password-control-toggle" aria-label={`${visible ? "پنهان کردن" : "نمایش"} ${label}`} aria-pressed={visible} onClick={() => setVisible(!visible)}>
        <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>{!visible && <path d="M3 21 21 3"/>}</svg>
      </button>
    </div>
  </div>;
}
