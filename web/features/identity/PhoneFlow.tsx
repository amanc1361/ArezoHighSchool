"use client";
import { useState, type FormEvent } from "react";
type Purpose = "register" | "reset" | "link" | "activate";
const titles: Record<Purpose, string> = {
  activate: "فعال‌سازی حساب تعیین‌شده توسط مدیر",
  register: "ثبت‌نام با موبایل",
  reset: "بازیابی رمز عبور",
  link: "اتصال شماره موبایل به حساب",
};
export function PhoneFlow({
  center,
  purpose,
}: {
  center: string;
  purpose: Purpose;
}) {
  const [id, setID] = useState(""),
    [mobile, setMobile] = useState(""),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false),
    [done, finish] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setMessage("");
    const body = id
      ? {
          id,
          code: form.get("code"),
          name: form.get("name") || "",
          username: form.get("username") || "",
          password: form.get("password") || "",
        }
      : { mobile, center, purpose };
    try {
      const r = await fetch("/api/mobile/" + (id ? "confirm" : "request"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!r.ok) {
        setMessage((await r.json()).message);
        return;
      }
      if (id) {
        finish(true);
        return;
      }
      setID((await r.json()).id);
      setMessage(
        "اگر شماره برای این درخواست مجاز باشد، کد پنج‌دقیقه‌ای ارسال می‌شود.",
      );
    } catch {
      setMessage("اتصال برقرار نشد. دوباره تلاش کنید.");
    } finally {
      setBusy(false);
    }
  }
  const content = done ? (
    <p role="status">
      {purpose === "link"
        ? "شماره تأیید شد."
        : "اطلاعات ثبت شد. با شماره موبایل و رمز عبور وارد شوید."}
    </p>
  ) : (
    <form className="stack" onSubmit={submit}>
      <label>
        شماره موبایل
        <input
          required
          type="tel"
          dir="ltr"
          autoComplete="tel"
          value={mobile}
          readOnly={!!id}
          onChange={(e) => setMobile(e.target.value)}
        />
      </label>
      {id && (
        <>
          <label>
            کد فعال‌سازی
            <input
              name="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              required
              maxLength={6}
            />
          </label>
          {purpose === "register" && (
            <>
              <label>
                نام و نام خانوادگی
                <input name="name" required maxLength={120} />
              </label>
              <label>
                نام کاربری دلخواه
                <input
                  name="username"
                  required
                  pattern="[a-zA-Z0-9][a-zA-Z0-9_.\-]{2,39}"
                  autoComplete="username"
                  dir="ltr"
                />
              </label>
              <small>
                نام کاربری می‌تواند کاملاً عددی باشد؛ ۳ تا ۴۰ نویسه وارد کنید.
              </small>
            </>
          )}
          {purpose !== "activate" && purpose !== "link" && (
            <label>
              رمز عبور جدید
              <input
                name="password"
                autoComplete="new-password"
                type="password"
                minLength={8}
                required
              />
            </label>
          )}
        </>
      )}
      <button disabled={busy}>
        {id ? "تأیید کد و ثبت" : "دریافت کد پیامکی"}
      </button>
      {id && (
        <button
          type="button"
          onClick={() => {
            setID("");
            setMessage("");
          }}
        >
          اصلاح شماره یا درخواست کد جدید
        </button>
      )}
      {message && <p role="status">{message}</p>}
    </form>
  );
  return purpose === "link" ? (
    <details className="card">
      <summary>{titles.link}</summary>
      {content}
    </details>
  ) : (
    content
  );
}
