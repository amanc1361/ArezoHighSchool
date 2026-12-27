"use client";
import { useState, type FormEvent } from "react";
import Link from "next/link";
import { PasswordInput } from "./PasswordInput";
export function InviteMember({
  center,
  roles,
  initial,
}: {
  center: string;
  roles: { code: string; title: string }[];
  initial?: { username: string; name: string; role: string; mobile: string };
}) {
  const [message, set] = useState(""),
    [busy, B] = useState(false),
    [created, setCreated] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget,
      fields = Object.fromEntries(new FormData(form));
    B(true);
    try {
      if (fields.password !== fields.confirmation) { set("رمز عبور و تکرار آن یکسان نیستند."); return; }
      const r = await fetch("/api/centers/" + encodeURIComponent(center) + "/members", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(fields),
      });
      if (!r.ok) {
        set((await r.json()).message);
        return;
      }
      form.reset();
      setCreated(String(fields.username));
    } catch {
      set("ثبت انجام نشد. دوباره تلاش کنید.");
    } finally {
      B(false);
    }
  }
  return (
    <section className="card create-account">
      {created ? <div role="status" className="stack">
        <h2>حساب فعال شد</h2>
        <p>کاربر می‌تواند با نام کاربری و رمز تعیین‌شده وارد شود.</p>
        <Link className="button" href={"/workspace/" + encodeURIComponent(center) + "/members?user=" + encodeURIComponent(created)}>مشاهدهٔ کاربر</Link>
      </div> :
      <form onSubmit={submit} className="create-account-grid">
        <label>
          نقش کاربر
          <select name="role" defaultValue={initial?.role || "student"}>
            {roles.map((r) => (
              <option value={r.code} key={r.code}>
                {r.title}
              </option>
            ))}
          </select>
        </label>
        <label>
          نام و نام خانوادگی
          <input name="name" defaultValue={initial?.name} required />
        </label>
        <label>
          شماره موبایل
          <input name="mobile" type="tel" dir="ltr" inputMode="tel" autoComplete="off" defaultValue={initial?.mobile} required />
          <small>این شماره برای ورود و بازیابی رمز استفاده می‌شود؛ پیش از ثبت آن را بررسی کنید.</small>
        </label>
        <label>
          نام کاربری اولیه
          <input name="username" defaultValue={initial?.username} dir="ltr" autoComplete="off" pattern="[a-zA-Z0-9][a-zA-Z0-9_.\-]{2,39}" title="۳ تا ۴۰ نویسهٔ لاتین یا عدد؛ می‌تواند کاملاً عددی باشد" required />
        </label>
        <PasswordInput name="password" label="رمز عبور اولیه" />
        <PasswordInput name="confirmation" label="تکرار رمز عبور" />
        <button disabled={busy}>ثبت و فعال‌سازی حساب</button>
        {message && <p role="status">{message}</p>}
      </form>
      }
    </section>
  );
}
