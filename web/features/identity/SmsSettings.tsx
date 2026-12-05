"use client";
import { useEffect, useState, type FormEvent } from "react";
import type { components } from "./schema";
type Settings = components["schemas"]["SmsSettings"];
export function SmsSettings() {
  const [settings, set] = useState<Settings | null>(null),
    [error, E] = useState(""),
    [busy, B] = useState(false);
  useEffect(() => {
    fetch("/api/sms/settings", { cache: "no-store" })
      .then(async (r) => {
        if (!r.ok) throw Error((await r.json()).message);
        set(await r.json());
      })
      .catch((e) => E(e.message));
  }, []);
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!settings) return;
    const form = e.currentTarget,
      fields = new FormData(form);
    B(true);
    try {
      const r = await fetch("/api/sms/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider: fields.get("provider"),
          template: fields.get("template"),
          key: fields.get("key"),
          revision: settings.revision,
        }),
      });
      if (!r.ok) {
        E((await r.json()).message);
        return;
      }
      const updated = await fetch("/api/sms/settings", { cache: "no-store" });
      if (!updated.ok) throw Error();
      set(await updated.json());
      (form.elements.namedItem("key") as HTMLInputElement).value = "";
      E("تنظیمات ذخیره شد.");
    } catch {
      E("دریافت نتیجه ممکن نشد. صفحه را بازخوانی کنید.");
    } finally {
      B(false);
    }
  }
  return (
    <section className="stack card">
      {settings && (
        <form key={settings.revision} className="stack" onSubmit={save}>
          <label>
            سرویس ارسال
            <select name="provider" defaultValue={settings.provider}>
              <option value="off">غیرفعال</option>
              {settings.local && <option value="local">شبیه‌ساز محلی</option>}
              <option value="kavenegar">کاوه‌نگار</option>
            </select>
          </label>
          <label>
            نام الگوی تأییدشده
            <input name="template" defaultValue={settings.template} dir="ltr" />
          </label>
          <label>
            کلید API
            <input
              name="key"
              type="password"
              autoComplete="new-password"
              dir="ltr"
            />
          </label>
          <p>
            {settings.hasKey
              ? "کلید ثبت شده است. برای حفظ آن، فیلد را خالی بگذارید."
              : "کلید سرویس ثبت نشده است."}
          </p>
          <button disabled={busy}>ذخیرهٔ تنظیمات پیامک</button>
        </form>
      )}
      {error && <p role="status">{error}</p>}
    </section>
  );
}
