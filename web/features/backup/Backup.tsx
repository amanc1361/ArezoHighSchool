"use client";
import { useEffect, useState, type FormEvent } from "react";
import { api, json } from "../notifications/types";
import { MobileHelp } from "../workspace/MobileHelp";
import "./backup.css";

type Meta = {
  name: string; kind: string; createdAt: string; createdBy: string;
  size: number; sha256: string; databaseSize: number; filesCount: number; filesSize: number;
  encrypted?: boolean; warning?: string;
};
type Settings = { enabled: boolean; hour: number; retention: number };
type Data = { items: Meta[]; settings: Settings; status?: { ready: boolean; encryption?: boolean; message?: string } };

const fa = (v: string | number) => String(v).replace(/[0-9]/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[Number(d)]);
const sizeLabel = (n: number) =>
  n >= 1024 * 1024 ? fa((n / 1024 / 1024).toFixed(1)) + " مگابایت"
  : n >= 1024 ? fa(Math.round(n / 1024)) + " کیلوبایت" : fa(n) + " بایت";
const dateLabel = (iso: string) =>
  new Intl.DateTimeFormat("fa-IR", { dateStyle: "medium", timeStyle: "short" }).format(new Date(iso));
const kindLabel = (k: string) =>
  k === "auto" ? "خودکار" : k === "pre-restore" ? "پیش از بازیابی" : k === "uploaded" ? "بارگذاری‌شده" : "دستی";

export function Backup({ center }: { center: string }) {
  const root = "/api/centers/" + encodeURIComponent(center) + "/backups";
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [restoring, setRestoring] = useState<Meta | null>(null);
  const [confirm, setConfirm] = useState("");
  const [settings, setSettings] = useState<Settings | null>(null);

  async function load(signal?: AbortSignal) {
    const d = await api<Data>(root, { signal });
    setData(d); setSettings(d.settings);
  }
  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal).catch((e) => { if (!controller.signal.aborted) setError(e.message); });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [root]);

  async function run(fn: () => Promise<void>, ok: string) {
    setBusy(true); setError(""); setStatus("");
    try { await fn(); setStatus(ok); await load(); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  const create = () => run(async () => { await api(root, { method: "POST" }); }, "پشتیبان تازه ساخته شد.");
  const remove = (m: Meta) => {
    if (!window.confirm("این فایل پشتیبان حذف شود؟")) return;
    run(async () => { await api(root + "/" + m.name, { method: "DELETE" }); }, "پشتیبان حذف شد.");
  };
  const restore = (e: FormEvent) => {
    e.preventDefault();
    if (!restoring) return;
    let warning = "";
    run(async () => {
      const res = await api<{ warning?: string }>(root + "/" + restoring.name + "/restore", json("POST", { confirm }));
      warning = res.warning || "";
      setRestoring(null); setConfirm("");
    }, "بازیابی انجام شد. پیش از بازیابی از وضعیت قبلی هم پشتیبان گرفته شد.")
      .then(() => { if (warning) setStatus((prev) => prev + " " + warning); });
  };
  const upload = (file: File | undefined) => {
    if (!file) return;
    const form = new FormData(); form.append("file", file);
    let warning = "";
    run(async () => {
      const meta = await api<Meta>(root + "/upload", { method: "POST", body: form });
      warning = meta.warning || "";
    }, "فایل پشتیبان بارگذاری و یکپارچگی آن بررسی شد.")
      .then(() => { if (warning) setStatus((prev) => prev + " " + warning); });
  };
  const saveSettings = (e: FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    run(async () => { await api(root + "/settings", json("PUT", settings)); }, "تنظیمات پشتیبان‌گیری خودکار ذخیره شد.");
  };

  const total = (data?.items ?? []).reduce((a, m) => a + m.size, 0);
  return (
    <section className="backup">
      <div className="bk-heading">
        <div>
          <h1>پشتیبان‌گیری</h1>
          <MobileHelp short="پشتیبان رمزنگاری‌شده از دیتابیس و فایل‌های بارگذاری‌شده. کلید اصلی سرور (SMS_MASTER_KEY) را امن نگه دارید؛ بدون آن بازیابی ممکن نیست.">
            <p>از دیتابیس و همهٔ فایل‌های بارگذاری‌شده (فایل‌های آموزشی، رسانه‌های سایت و عکس پروفایل‌ها) در یک فایل پشتیبان رمزنگاری‌شده گرفته می‌شود و هنگام بازیابی، یکپارچگی آن بررسی می‌شود؛ فایل دستکاری‌شده بازیابی نمی‌شود.</p>
            <p className="bk-note">رمزنگاری با کلید اصلی سرور (SMS_MASTER_KEY) انجام می‌شود؛ این کلید را همیشه نگه دارید و از آن نسخهٔ امن داشته باشید، چون بدون همان کلید، پشتیبان‌های رمزنگاری‌شده قابل بازیابی نیستند.</p>
          </MobileHelp>
        </div>
        <button className="bk-primary" disabled={busy} onClick={create}>ساخت پشتیبان همین حالا</button>
      </div>
      {error && <p className="bk-alert" role="alert">{error}</p>}
      {data?.status && !data.status.ready && <p className="bk-alert" role="alert">{data.status.message || "پشتیبان‌گیری روی سرور آماده نیست."}</p>}
      {status && <p className="bk-status" role="status">{status}</p>}
      {!data && !error && <p className="bk-loading">در حال بارگذاری…</p>}
      {data && (
        <>
          <div className="bk-stats">
            <div><strong>{fa(data.items.length)}</strong><span>فایل پشتیبان</span></div>
            <div><strong>{sizeLabel(total)}</strong><span>حجم کل روی سرور</span></div>
            <div><strong>{data.items[0] ? dateLabel(data.items[0].createdAt) : "—"}</strong><span>آخرین پشتیبان</span></div>
          </div>

          {settings && (
            <form className="bk-card" onSubmit={saveSettings}>
              <h2>پشتیبان‌گیری خودکار</h2>
              <div className="bk-grid">
                <label className="bk-check">
                  <input type="checkbox" checked={settings.enabled}
                    onChange={(e) => setSettings({ ...settings, enabled: e.target.checked })} />
                  هر روز خودکار پشتیبان گرفته شود
                </label>
                <label>ساعت اجرا (به وقت تهران)
                  <input type="number" min={0} max={23} value={settings.hour}
                    onChange={(e) => setSettings({ ...settings, hour: Number(e.target.value) })} />
                </label>
                <label>نگهداری چند پشتیبان آخر
                  <input type="number" min={1} max={365} value={settings.retention}
                    onChange={(e) => setSettings({ ...settings, retention: Number(e.target.value) })} />
                </label>
              </div>
              <p className="bk-note">پشتیبان‌های قدیمی‌تر از این تعداد خودکار حذف می‌شوند. پیشنهاد: هر از گاهی یک پشتیبان را دانلود و بیرون از سرور نگه دارید.</p>
              <button className="bk-secondary" disabled={busy}>ذخیرهٔ تنظیمات</button>
            </form>
          )}

          <div className="bk-card">
            <h2>بارگذاری فایل پشتیبان</h2>
            <p className="bk-note">اگر فایل پشتیبان را قبلاً دانلود کرده‌اید، اینجا بارگذاریش کنید تا در فهرست بیاید و بتوانید بازیابی کنید.</p>
            <label className="bk-secondary bk-upload">
              انتخاب فایل پشتیبان
              <input type="file" accept=".gz,.tar.gz" hidden disabled={busy}
                onChange={(e) => upload(e.target.files?.[0])} />
            </label>
          </div>

          {restoring && (
            <form className="bk-card bk-restore" onSubmit={restore}>
              <h2>بازیابی پشتیبان</h2>
              <MobileHelp short="همهٔ داده‌های فعلی با این پشتیبان جایگزین می‌شود؛ پیش از بازیابی از وضعیت فعلی پشتیبان گرفته می‌شود.">
                <p>با بازیابی، همهٔ داده‌های فعلی با داده‌های این پشتیبان جایگزین می‌شود و کاربران ممکن است نیاز به ورود دوباره داشته باشند. پیش از بازیابی، از وضعیت فعلی هم خودکار پشتیبان گرفته می‌شود.</p>
              </MobileHelp>
              {!restoring.encrypted && <p className="bk-alert" role="alert">{restoring.warning || "این پشتیبان قدیمی و بدون رمزنگاری است."}</p>}
              <p dir="ltr" className="bk-name">{restoring.name}</p>
              <label>برای تأیید، واژهٔ «بازیابی» را بنویسید
                <input value={confirm} onChange={(e) => setConfirm(e.target.value)} autoFocus />
              </label>
              <div className="bk-actions">
                <button className="bk-danger" disabled={busy || confirm !== "بازیابی"}>بازیابی کن</button>
                <button type="button" className="bk-secondary" disabled={busy}
                  onClick={() => { setRestoring(null); setConfirm(""); }}>انصراف</button>
              </div>
            </form>
          )}

          {data.items.length === 0 ? (
            <div className="bk-empty"><strong>هنوز پشتیبانی گرفته نشده است.</strong><br />با دکمهٔ «ساخت پشتیبان همین حالا» اولین پشتیبان را بسازید.</div>
          ) : (
            <ul className="bk-list">
              {data.items.map((m) => (
                <li className="bk-row" key={m.name}>
                  <span className="bk-kind">{kindLabel(m.kind)}</span>
                  <div className="bk-main">
                    <strong>{dateLabel(m.createdAt)}</strong>
                    <span>{sizeLabel(m.size)} · دیتابیس {sizeLabel(m.databaseSize)} · {fa(m.filesCount)} فایل بارگذاری‌شده{m.createdBy ? " · " + m.createdBy : ""}</span>
                    <span dir="ltr" className="bk-name">{m.name}</span>
                    {m.sha256 && <span dir="ltr" className="bk-sha">SHA-256: {m.sha256.slice(0, 16)}…</span>}
                    <span>{m.encrypted ? "رمزنگاری‌شده" : "بدون رمز (قدیمی)"}</span>
                  </div>
                  <div className="bk-actions">
                    <a className="bk-secondary" href={root + "/" + m.name}>دانلود</a>
                    <button className="bk-secondary" disabled={busy} onClick={() => { setRestoring(m); setConfirm(""); }}>بازیابی</button>
                    <button className="bk-danger" disabled={busy} onClick={() => remove(m)}>حذف</button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
