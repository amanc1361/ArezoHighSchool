"use client";
import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import type { components } from "./schema";

export function LoginForm({ center }: { center: string }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const router = useRouter();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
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
      setBusy(false);
    }
  }
  return (
    <form className="stack" onSubmit={submit}>
      <label>
        شماره موبایل یا نام کاربری
        <input name="username" required autoComplete="username" dir="auto" />
      </label>
      <label>
        رمز عبور
        <input
          name="password"
          required
          type="password"
          autoComplete="current-password"
          dir="ltr"
        />
      </label>
      <button disabled={busy}>{busy ? "در حال ورود…" : "ورود"}</button>
      {message && <p role="alert">{message}</p>}
    </form>
  );
}
