"use client";
import { useState, type FormEvent } from "react";
export function InviteMember({
  center,
  roles,
}: {
  center: string;
  roles: { code: string; title: string }[];
}) {
  const [message, set] = useState(""),
    [busy, B] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget,
      fields = Object.fromEntries(new FormData(form));
    B(true);
    try {
      const r = await fetch("/api/mobile/invite", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...fields, center }),
      });
      if (!r.ok) {
        set((await r.json()).message);
        return;
      }
      form.reset();
      set(
        "حساب اولیه ثبت شد. کاربر تا هفت روز فرصت دارد از صفحهٔ ورود، شمارهٔ خود را تأیید کند.",
      );
    } catch {
      set("ثبت انجام نشد. دوباره تلاش کنید.");
    } finally {
      B(false);
    }
  }
  return (
    <section className="card create-account">
      <form onSubmit={submit} className="create-account-grid">
        <label>
          نقش کاربر
          <select name="role" defaultValue="student">
            {roles.map((r) => (
              <option value={r.code} key={r.code}>
                {r.title}
              </option>
            ))}
          </select>
        </label>
        <label>
          نام و نام خانوادگی
          <input name="name" required />
        </label>
        <label>
          شماره موبایل
          <input name="mobile" type="tel" required />
        </label>
        <label>
          نام کاربری اولیه
          <input name="username" required />
        </label>
        <label>
          رمز عبور اولیه
          <input
            name="password"
            type="password"
            autoComplete="new-password"
            minLength={8}
            required
          />
        </label>
        <button disabled={busy}>ثبت حساب اولیه</button>
        {message && <p role="status">{message}</p>}
      </form>
    </section>
  );
}
