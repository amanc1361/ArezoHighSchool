"use client";
import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { PasswordInput } from "./PasswordInput";
export function InviteMember({
  center,
  roles,
  initial,
}: {
  center: string;
  roles: { code: string; title: string }[];
  initial?: { username: string; name: string; role: string };
}) {
  const router = useRouter();
  const [message, set] = useState(""),
    [busy, B] = useState(false);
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
        body: JSON.stringify({ ...fields, center }),
      });
      if (!r.ok) {
        set((await r.json()).message);
        return;
      }
      form.reset();
      set("حساب فعال شد. کاربر می‌تواند با نام کاربری و رمز تعیین‌شده وارد شود.");
      router.refresh();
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
          نام کاربری اولیه
          <input name="username" defaultValue={initial?.username} dir="ltr" autoComplete="off" pattern="[a-zA-Z][a-zA-Z0-9_.\-]{2,39}" title="۳ تا ۴۰ نویسهٔ لاتین؛ آغاز با حرف" required />
        </label>
        <PasswordInput name="password" label="رمز عبور اولیه" />
        <PasswordInput name="confirmation" label="تکرار رمز عبور" />
        <button disabled={busy}>ثبت و فعال‌سازی حساب</button>
        {message && <p role="status">{message}</p>}
      </form>
    </section>
  );
}
