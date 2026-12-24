"use client";
import { useState, type FormEvent } from "react";
import { PasswordInput } from "./PasswordInput";

export function PasswordForm({ center, username }: { center: string; username?: string }) {
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form));
    if (values.password !== values.confirmation) { setMessage("رمز جدید و تکرار آن یکسان نیستند."); return; }
    setBusy(true);
    setMessage("");
    try {
      const path = "/api/centers/" + encodeURIComponent(center) + (username ? "/members/" + encodeURIComponent(username) + "/password" : "/password");
      const response = await fetch(path, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(values) });
      if (!response.ok) { setMessage((await response.json()).message || "ثبت رمز انجام نشد."); return; }
      form.reset();
      setMessage(username ? "رمز جدید ثبت شد و نشست‌های قبلی این کاربر بسته شدند." : "رمز شما تغییر کرد. نشست‌های دیگر شما بسته شدند.");
    } catch { setMessage("ارتباط برقرار نشد. دوباره تلاش کنید."); }
    finally { setBusy(false); }
  }
  return <section className="card password-settings">
    {!username && <h2>تغییر رمز عبور من</h2>}
    <p>{username ? "با ثبت رمز جدید، کاربر از همهٔ دستگاه‌ها خارج می‌شود و برای ورود به همهٔ مراکز به این رمز نیاز دارد." : "برای تغییر رمز، رمز فعلی خود را وارد کنید."}</p>
    <form aria-label={username ? "تغییر رمز " + username : "تغییر رمز عبور من"} className="password-settings-form" onSubmit={submit}>
      {!username && <PasswordInput name="currentPassword" label="رمز عبور فعلی" autoComplete="current-password" />}
      <PasswordInput name="password" label="رمز عبور جدید" />
      <PasswordInput name="confirmation" label="تکرار رمز عبور جدید" />
      <button disabled={busy}>{busy ? "در حال ثبت…" : "ثبت رمز جدید"}</button>
      {message && <p role="status">{message}</p>}
    </form>
  </section>;
}
