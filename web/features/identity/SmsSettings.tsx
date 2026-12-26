"use client";
import { useEffect, useState, type FormEvent } from "react";
import { normalizeDigits } from "../../lib/locale";
import type { components } from "./schema";
import styles from "../notifications/notifications.module.css";

type Settings = components["schemas"]["SmsSettings"];

async function loadSettings() {
  const response = await fetch("/api/sms/settings", { cache: "no-store" });
  if (!response.ok) throw Error((await response.json()).message);
  return (await response.json()) as Settings;
}

export function SmsSettings() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [provider, setProvider] = useState("");
  const [sender, setSender] = useState("");

  function apply(value: Settings) {
    setSettings(value);
    setSender(value.sender);
    setProvider(value.provider);
  }

  useEffect(() => {
    loadSettings()
      .then(apply)
      .catch(() =>
        setError("تنظیمات پیامک دریافت نشد. صفحه را بازخوانی کنید."),
      );
  }, []);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!settings || busy) return;
    const fields = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    setSaved(false);
    try {
      const response = await fetch("/api/sms/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider,
          sender,
          template: fields.get("template"),
          key: fields.get("key"),
          revision: settings.revision,
        }),
      });
      if (!response.ok) {
        setError(
          response.status === 409
            ? "تنظیمات تغییر کرده است. صفحه را بازخوانی کنید و دوباره تغییر دهید."
            : (await response.json()).message,
        );
        return;
      }
      apply(await loadSettings());
      setSaved(true);
    } catch {
      setError("نتیجهٔ ذخیره مشخص نیست. صفحه را بازخوانی کنید.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className={styles.editor}>
      <div className={styles.ruleHeading}>
        <div>
          <h2>تنظیمات پنل پیامک</h2>
          <p>این تنظیمات برای همهٔ مراکز سامانه مشترک است.</p>
        </div>
      </div>
      {!settings && !error && <p role="status">در حال دریافت تنظیمات…</p>}
      {settings && (
        <form
          key={settings.revision}
          onSubmit={save}
          onChange={() => setSaved(false)}
        >
          <fieldset className={styles.formbody} disabled={busy}>
            <legend className={styles.sr}>اتصال به سرویس پیامک</legend>
            <div className={styles.twocol}>
              <label>
                سرویس ارسال
                <select
                  name="provider"
                  value={provider}
                  onChange={(e) => setProvider(e.target.value)}
                >
                  <option value="off">غیرفعال</option>
                  {settings.local && (
                    <option value="local">شبیه‌ساز محلی</option>
                  )}
                  <option value="kavenegar">کاوه‌نگار</option>
                </select>
              </label>
              <label htmlFor="shared-sender">
                خط ارسال پیامک
                <input
                  id="shared-sender"
                  name="sender"
                  inputMode="numeric"
                  dir="ltr"
                  maxLength={20}
                  pattern="[0-9]*"
                  value={sender}
                  aria-describedby="sender-help"
                  onChange={(e) =>
                    setSender(normalizeDigits(e.target.value.trim()))
                  }
                />
              </label>
            </div>
            <p id="sender-help" className={styles.muted}>
              همهٔ پیامک‌های رویدادها از این خط ارسال می‌شوند. کد ورود از الگوی
              تأییدشده استفاده می‌کند.
            </p>
            {provider === "local" && (
              <p className={styles.hint}>
                شبیه‌ساز فعال است. پیامکی به گوشی ارسال نمی‌شود.
              </p>
            )}
            {provider === "kavenegar" && !sender && (
              <p className={styles.hint}>
                برای ارسال پیامک رویدادها، شمارهٔ خط مجاز کاوه‌نگار را وارد کنید.
              </p>
            )}
            <div className={styles.twocol}>
              <label>
                نام الگوی کد ورود
                <input
                  name="template"
                  required={provider === "kavenegar"}
                  defaultValue={settings.template}
                  dir="ltr"
                />
              </label>
              <label>
                کلید API
                <input
                  name="key"
                  type="password"
                  required={provider === "kavenegar" && !settings.hasKey}
                  autoComplete="new-password"
                  dir="ltr"
                />
              </label>
            </div>
            {settings.hasKey && (
              <p className={styles.muted}>
                برای حفظ کلید فعلی، کادر کلید را خالی بگذارید.
              </p>
            )}
            <div className={styles.actions}>
              <button>{busy ? "در حال ذخیره…" : "ذخیرهٔ تنظیمات پیامک"}</button>
            </div>
          </fieldset>
        </form>
      )}
      {error && (
        <p role="alert" className={styles.notice}>
          {error}
        </p>
      )}
      {saved && <p role="status">تنظیمات پیامک ذخیره شد.</p>}
    </section>
  );
}
