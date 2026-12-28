"use client";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { normalizeDigits } from "../../lib/locale";
import styles from "../notifications/notifications.module.css";

type Settings = {
  username: string;
  sender: string;
  provider: string;
  template: string;
  hasKey: boolean;
  revision: number;
  local: boolean;
};
type SmsTemplate = {
  id: string;
  name: string;
  bodyId: number;
  body: string;
  variables: string[];
};
type Mapping = {
  eventKind: string;
  templateId: string;
  variableSources: string[];
};

const EVENTS: [string, string][] = [
  ["otp", "کد ورود (OTP)"],
  ["attendance.finalized", "نهایی‌شدن دفتر حضور"],
  ["attendance.reopened", "بازگشایی دفتر حضور"],
  ["activity.published", "انتشار تکلیف یا ارزیابی"],
  ["activity.cancelled", "لغو تکلیف یا ارزیابی"],
  ["submission.received", "دریافت نسخهٔ تحویل هنرجو"],
  ["grade.released", "انتشار نمره و بازخورد"],
  ["session.cancelled", "لغو جلسه"],
  ["session.rescheduled", "جابه‌جایی جلسه"],
  ["session.makeup", "جلسهٔ جبرانی"],
  ["enrollment.changed", "تغییر ثبت‌نام هنرجو"],
  ["exam.published", "انتشار آزمون برای داوطلبان"],
  ["exam.submitted", "ثبت نهایی پاسخ‌برگ آزمون"],
  ["exam.result", "انتشار کارنامهٔ آزمون"],
  ["task.assigned", "واگذاری کار"],
  ["task.overdue", "گذشتن از موعد کار"],
  ["tuition.issued", "صدور صورتحساب شهریه"],
  ["tuition.paid", "ثبت پرداخت شهریه"],
  ["tuition.reversed", "اصلاح دریافت شهریه"],
];
const SOURCES: [string, string][] = [
  ["code", "کد ورود"],
  ["event", "عنوان رویداد"],
  ["center", "نام مرکز"],
  ["date", "تاریخ و ساعت"],
  ["recipient", "نام گیرنده"],
  ["subject", "نام هنرجو"],
  ["title", "عنوان اعلان"],
  ["body", "متن اعلان"],
];

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, { cache: "no-store", ...init });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw Error(body.message || "درخواست ناموفق بود.");
  }
  return response.status === 204 ? (undefined as T) : response.json();
}
const json = (method: string, value: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(value),
});

export function SmsSettings() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [templates, setTemplates] = useState<SmsTemplate[]>([]);
  const [mappings, setMappings] = useState<Mapping[]>([]);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const [busy, setBusy] = useState(false);
  const [provider, setProvider] = useState("");
  const [sender, setSender] = useState("");
  const [editing, setEditing] = useState<SmsTemplate | null>(null);
  const [testResult, setTestResult] = useState("");

  const load = useCallback(async () => {
    const [s, t, m] = await Promise.all([
      api<Settings>("/api/sms/settings"),
      api<SmsTemplate[]>("/api/sms/templates"),
      api<Mapping[]>("/api/sms/mappings"),
    ]);
    setSettings(s);
    setSender(s.sender);
    setProvider(s.provider);
    setTemplates(t);
    setMappings(m);
  }, []);
  useEffect(() => {
    load().catch(() => setError("تنظیمات پیامک دریافت نشد. صفحه را بازخوانی کنید."));
  }, [load]);

  async function run(action: () => Promise<void>, ok: string) {
    if (busy) return;
    setBusy(true);
    setError("");
    setSaved("");
    try {
      await action();
      await load();
      setSaved(ok);
    } catch (e) {
      setError(e instanceof Error ? e.message : "درخواست ناموفق بود.");
    } finally {
      setBusy(false);
    }
  }

  function saveSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!settings) return;
    const fields = new FormData(event.currentTarget);
    void run(
      () =>
        api(
          "/api/sms/settings",
          json("PUT", {
            provider,
            sender,
            username: fields.get("username") || "",
            template: fields.get("template") || "",
            key: fields.get("key") || "",
            revision: settings.revision,
          }),
        ),
      "تنظیمات پیامک ذخیره شد.",
    );
  }

  function saveTemplate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const body = String(fields.get("body") || "");
    const variables = [
      ...new Set(
        [...body.matchAll(/\{([^{}]+)\}/g)].map((m) => m[1].trim()).filter(Boolean),
      ),
    ];
    const value = {
      name: fields.get("name"),
      bodyId: Number(normalizeDigits(String(fields.get("bodyId") || ""))),
      body,
      variables,
    };
    void run(async () => {
      if (editing?.id) await api(`/api/sms/templates/${editing.id}`, json("PUT", value));
      else await api("/api/sms/templates", json("POST", value));
      setEditing(null);
    }, "قالب پیامکی ذخیره شد.");
  }

  function testTemplate(event: FormEvent<HTMLFormElement>, template: SmsTemplate) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    void run(async () => {
      const result = await api<{ state: string; providerId: string; detail: string }>(
        `/api/sms/templates/${template.id}/test`,
        json("POST", {
          phone: normalizeDigits(String(fields.get("phone") || "")),
          values: template.variables.map((_, i) => String(fields.get(`value-${i}`) || "")),
        }),
      );
      setTestResult(
        `نتیجهٔ ارسال آزمایشی «${template.name}»: ${result.state}${result.providerId ? ` · شناسهٔ پنل ${result.providerId}` : ""}${result.detail ? ` · ${result.detail}` : ""}`,
      );
    }, "ارسال آزمایشی انجام شد.");
  }

  function saveMapping(kind: string, templateId: string, sources: string[]) {
    void run(
      () => api("/api/sms/mappings", json("PUT", { eventKind: kind, templateId, variableSources: sources })),
      "اتصال قالب ذخیره شد.",
    );
  }

  return (
    <section className={styles.editor}>
      <div className={styles.ruleHeading}>
        <div>
          <h2>تنظیمات پنل پیامک</h2>
          <p>این تنظیمات برای همهٔ مراکز سامانه مشترک است و فقط مدیر سامانه به آن دسترسی دارد.</p>
        </div>
      </div>
      {!settings && !error && <p role="status">در حال دریافت تنظیمات…</p>}
      {settings && (
        <form key={settings.revision} onSubmit={saveSettings} onChange={() => setSaved("")}>
          <fieldset className={styles.formbody} disabled={busy}>
            <legend className={styles.sr}>اتصال به سرویس پیامک</legend>
            <div className={styles.twocol}>
              <label>
                سرویس ارسال
                <select name="provider" value={provider} onChange={(e) => setProvider(e.target.value)}>
                  <option value="off">غیرفعال</option>
                  {settings.local && <option value="local">شبیه‌ساز محلی</option>}
                  <option value="negaresh">نگرش پیامک (payamak-panel)</option>
                  <option value="kavenegar">کاوه‌نگار</option>
                </select>
              </label>
              <label htmlFor="shared-sender">
                شمارهٔ ارسال (خط پیامک)
                <input
                  id="shared-sender"
                  name="sender"
                  inputMode="numeric"
                  dir="ltr"
                  maxLength={20}
                  pattern="[0-9]*"
                  value={sender}
                  onChange={(e) => setSender(normalizeDigits(e.target.value.trim()))}
                />
              </label>
            </div>
            {provider === "negaresh" && (
              <>
                <div className={styles.twocol}>
                  <label>
                    نام کاربری پنل نگرش
                    <input name="username" required defaultValue={settings.username} dir="ltr" autoComplete="off" />
                  </label>
                  <label>
                    رمز عبور / ApiKey پنل
                    <input
                      name="key"
                      type="password"
                      required={!settings.hasKey}
                      autoComplete="new-password"
                      dir="ltr"
                    />
                  </label>
                </div>
                <p className={styles.muted}>
                  رمز عبور رمز‌شده ذخیره می‌شود و هرگز نمایش داده نمی‌شود؛ برای حفظ رمز فعلی کادر را خالی بگذارید.
                  اگر پنل نگرش محدودیت IP یا ApiKey جدا دارد، آی‌پی سرور را در پنل مجاز کنید.
                </p>
              </>
            )}
            {provider === "kavenegar" && (
              <div className={styles.twocol}>
                <label>
                  نام الگوی کد ورود
                  <input name="template" required defaultValue={settings.template} dir="ltr" />
                </label>
                <label>
                  کلید API
                  <input name="key" type="password" required={!settings.hasKey} autoComplete="new-password" dir="ltr" />
                </label>
              </div>
            )}
            {provider === "local" && <p className={styles.hint}>شبیه‌ساز فعال است. پیامکی به گوشی ارسال نمی‌شود.</p>}
            <div className={styles.actions}>
              <button>{busy ? "در حال ذخیره…" : "ذخیرهٔ تنظیمات پیامک"}</button>
            </div>
          </fieldset>
        </form>
      )}

      <div className={styles.ruleHeading}>
        <div>
          <h2>قالب‌های پیامکی</h2>
          <p>
            عین قالبی را که در سامانهٔ پیامکی تعریف کرده‌اید اینجا وارد کنید؛ کد قالب (bodyId) را دستی از پنل
            بردارید و متغیرها را با {"{0}"} یا {"{نام}"} در متن مشخص کنید.
          </p>
        </div>
        <button type="button" onClick={() => setEditing({ id: "", name: "", bodyId: 0, body: "", variables: [] })}>
          قالب تازه
        </button>
      </div>
      {templates.length === 0 && <p className={styles.muted}>هنوز قالبی تعریف نشده است.</p>}
      {templates.map((template) => (
        <article key={template.id} className={styles.hint}>
          <strong>{template.name}</strong> · کد قالب <span dir="ltr">{template.bodyId}</span>
          <p dir="auto">{template.body}</p>
          <p className={styles.muted}>
            متغیرها به ترتیب: {template.variables.length ? template.variables.join("، ") : "بدون متغیر"}
          </p>
          <div className={styles.actions}>
            <button type="button" onClick={() => setEditing(template)}>ویرایش</button>
            <button
              type="button"
              onClick={() =>
                void run(() => api(`/api/sms/templates/${template.id}`, { method: "DELETE" }), "قالب حذف شد.")
              }
            >
              حذف
            </button>
          </div>
          <form onSubmit={(e) => testTemplate(e, template)} className={styles.formbody}>
            <div className={styles.twocol}>
              <label>
                شمارهٔ ارسال آزمایشی
                <input name="phone" required inputMode="tel" dir="ltr" placeholder="09120000000" />
              </label>
              {template.variables.map((variable, i) => (
                <label key={variable}>
                  مقدار «{variable}»
                  <input name={`value-${i}`} />
                </label>
              ))}
            </div>
            <div className={styles.actions}>
              <button disabled={busy}>ارسال آزمایشی</button>
            </div>
          </form>
        </article>
      ))}
      {testResult && <p role="status">{testResult}</p>}
      {editing && (
        <form key={editing.id || "new"} onSubmit={saveTemplate} className={styles.formbody}>
          <div className={styles.twocol}>
            <label>
              نام قالب
              <input name="name" required defaultValue={editing.name} />
            </label>
            <label>
              کد قالب در پنل (bodyId)
              <input name="bodyId" required inputMode="numeric" dir="ltr" defaultValue={editing.bodyId || ""} />
            </label>
          </div>
          <label>
            متن قالب، عین متن پنل پیامکی
            <textarea
              name="body"
              required
              rows={3}
              defaultValue={editing.body}
              placeholder="کد ورود شما {0} است. هنرستان آرزو"
            />
          </label>
          <div className={styles.actions}>
            <button disabled={busy}>{editing.id ? "ذخیرهٔ قالب" : "افزودن قالب"}</button>
            <button type="button" onClick={() => setEditing(null)}>انصراف</button>
          </div>
        </form>
      )}

      <div className={styles.ruleHeading}>
        <div>
          <h2>اتصال قالب به پیامک‌های ارسالی</h2>
          <p>
            برای هر رویداد قالب را انتخاب کنید و مشخص کنید هر متغیر قالب از کجا پر شود. بدون قالب، پیامک
            رویدادها به‌صورت متن آزاد از خط ارسال می‌رود؛ کد ورود حتماً قالب می‌خواهد.
          </p>
        </div>
      </div>
      {EVENTS.map(([kind, title]) => {
        const mapping = mappings.find((m) => m.eventKind === kind);
        const template = templates.find((t) => t.id === mapping?.templateId);
        return (
          <MappingRow
            key={`${kind}-${mapping?.templateId || ""}-${mapping?.variableSources.join(",") || ""}`}
            title={title}
            templates={templates}
            template={template}
            sources={mapping?.variableSources || []}
            busy={busy}
            onSave={(templateId, sources) => saveMapping(kind, templateId, sources)}
          />
        );
      })}
      {error && (
        <p role="alert" className={styles.notice}>
          {error}
        </p>
      )}
      {saved && <p role="status">{saved}</p>}
    </section>
  );
}

function MappingRow({
  title,
  templates,
  template,
  sources,
  busy,
  onSave,
}: {
  title: string;
  templates: SmsTemplate[];
  template?: SmsTemplate;
  sources: string[];
  busy: boolean;
  onSave: (templateId: string, sources: string[]) => void;
}) {
  const [templateId, setTemplateId] = useState(template?.id || "");
  const chosen = templates.find((t) => t.id === templateId);
  const [values, setValues] = useState<string[]>(sources);
  return (
    <form
      className={styles.formbody}
      onSubmit={(e) => {
        e.preventDefault();
        onSave(templateId, chosen ? chosen.variables.map((_, i) => values[i] || "event") : []);
      }}
    >
      <div className={styles.twocol}>
        <label>
          {title}
          <select value={templateId} onChange={(e) => setTemplateId(e.target.value)}>
            <option value="">بدون قالب (متن آزاد)</option>
            {templates.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} (کد {t.bodyId})
              </option>
            ))}
          </select>
        </label>
        {chosen?.variables.map((variable, i) => (
          <label key={variable}>
            متغیر «{variable}» از
            <select
              value={values[i] || "event"}
              onChange={(e) =>
                setValues((old) => {
                  const next = [...old];
                  next[i] = e.target.value;
                  return next;
                })
              }
            >
              {SOURCES.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>
      <div className={styles.actions}>
        <button disabled={busy}>ذخیرهٔ اتصال</button>
      </div>
    </form>
  );
}
