"use client";
import { useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import type { components } from "./schema";

export function LoginForm({ center }: { center: string }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const submitting = useRef(false);
  const router = useRouter();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;
    submitting.current = true;
    const form = new FormData(event.currentTarget);
    const data: components["schemas"]["Login"] = {
      username: String(form.get("username")),
      password: String(form.get("password")),
      center,
    };
    setBusy(true);
    setMessage("");
    try {
      const result = await fetch("/api/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      if (!result.ok) {
        const error: components["schemas"]["Error"] = await result.json();
        setMessage(error.message);
        return;
      }
      router.replace("/workspace/" + encodeURIComponent(center));
      router.refresh();
    } catch {
      setMessage("ارتباط برقرار نشد. دوباره تلاش کنید.");
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }
  return (
    <form className="stack" onSubmit={submit} aria-busy={busy}>
      <label>
        شماره موبایل یا نام کاربری
        <input name="username" required autoComplete="username" autoCapitalize="none" spellCheck={false} enterKeyHint="next" dir="auto" />
      </label>
      <label>
        رمز عبور
        <span className="auth-password-field">
          <input
            name="password"
            required
            type={showPassword ? "text" : "password"}
            enterKeyHint="go"
            autoComplete="current-password"
            dir="ltr"
          />
          <button
            type="button"
            className="auth-password-toggle"
            aria-label={showPassword ? "پنهان کردن رمز عبور" : "نمایش رمز عبور"}
            aria-pressed={showPassword}
            onClick={() => setShowPassword((visible) => !visible)}
          >
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6S2 12 2 12Z" />
              <circle cx="12" cy="12" r="3" />
              {!showPassword && <path d="M3 21 21 3" />}
            </svg>
          </button>
        </span>
      </label>
      <button disabled={busy}>{busy ? "در حال ورود…" : "ورود"}</button>
      {message && <p role="alert">{message}</p>}
    </form>
  );
}
