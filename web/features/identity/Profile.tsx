"use client";
import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { useRouter } from "next/navigation";
import { PasswordForm } from "./PasswordForm";
import { PushToggle } from "./PushToggle";
import "./profile.css";

type Settings = {
  notifySms: boolean;
  notifyInApp: boolean;
  notifyPush: boolean;
  density: "comfortable" | "compact";
  dateFormat: "jalali" | "gregorian" | "both";
  showMobile: boolean;
};
type ProfileData = {
  username: string; name: string; mobile: string; role: string; roleTitle: string;
  centerTitle: string; hasAvatar: boolean; avatarVersion: number;
  canEditName: boolean; sessions: number; settings: Settings;
};
const tabs = [
  { id: "info", title: "مشخصات" },
  { id: "security", title: "امنیت" },
  { id: "settings", title: "تنظیمات" },
  { id: "sessions", title: "نشست‌ها" },
] as const;
type Tab = (typeof tabs)[number]["id"];
const fa = (n: number) => n.toLocaleString("fa-IR");

function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((w) => w.charAt(0)).join(" ");
}
function datePreview(format: Settings["dateFormat"]) {
  const now = new Date();
  const jalali = new Intl.DateTimeFormat("fa-IR-u-ca-persian", { dateStyle: "full" }).format(now);
  const gregorian = new Intl.DateTimeFormat("fa-IR-u-ca-gregory", { dateStyle: "full" }).format(now);
  return format === "jalali" ? jalali : format === "gregorian" ? gregorian : jalali + "  ·  " + gregorian;
}

export function Profile({ center, fallbackName, fallbackRole }: { center: string; fallbackName: string; fallbackRole: string }) {
  const router = useRouter();
  const base = "/api/centers/" + encodeURIComponent(center) + "/profile";
  const [tab, setTab] = useState<Tab>("info");
  const [profile, setProfile] = useState<ProfileData | null>(null);
  const [name, setName] = useState("");
  const [settings, setSettings] = useState<Settings | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState("");
  const [confirmLogout, setConfirmLogout] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    fetch(base).then(async (r) => {
      if (!r.ok) throw new Error();
      const p: ProfileData = await r.json();
      setProfile(p); setName(p.name); setSettings(p.settings);
    }).catch(() => setMessage("بارگذاری پروفایل انجام نشد. صفحه را تازه‌سازی کنید."));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [center]);

  async function save(nextSettings = settings) {
    if (!profile || !nextSettings) return;
    setBusy(true); setMessage("");
    try {
      const r = await fetch(base, {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, mobile: profile.mobile, settings: nextSettings }),
      });
      const body = await r.json().catch(() => ({}));
      if (!r.ok) { setMessage(body.message || "ذخیره انجام نشد."); return; }
      setProfile(body); setName(body.name); setSettings(body.settings);
      document.querySelector(".workspace-shell")?.setAttribute("data-density", body.settings.density);
      setMessage("تغییرات ذخیره شد.");
      router.refresh();
    } catch { setMessage("ارتباط برقرار نشد. دوباره تلاش کنید."); }
    finally { setBusy(false); }
  }

  async function upload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
      setMessage("فقط تصویر PNG، JPEG یا WebP مجاز است."); return;
    }
    if (file.size > 2 * 1024 * 1024) { setMessage("حجم تصویر نباید بیشتر از ۲ مگابایت باشد."); return; }
    setPreview(URL.createObjectURL(file));
    setBusy(true); setMessage("");
    try {
      const form = new FormData(); form.append("avatar", file);
      const r = await fetch(base + "/avatar", { method: "POST", body: form });
      const body = await r.json().catch(() => ({}));
      if (!r.ok) { setPreview(""); setMessage(body.message || "بارگذاری تصویر انجام نشد."); return; }
      setProfile((p) => p && { ...p, hasAvatar: true, avatarVersion: body.avatarVersion });
      setMessage("تصویر پروفایل به‌روزرسانی شد.");
      router.refresh();
    } catch { setPreview(""); setMessage("ارتباط برقرار نشد. دوباره تلاش کنید."); }
    finally { setBusy(false); }
  }

  async function removeAvatar() {
    setBusy(true); setMessage("");
    try {
      const r = await fetch(base + "/avatar", { method: "DELETE" });
      if (!r.ok) { setMessage((await r.json().catch(() => ({}))).message || "حذف تصویر انجام نشد."); return; }
      setPreview("");
      setProfile((p) => p && { ...p, hasAvatar: false, avatarVersion: Date.now() });
      setMessage("تصویر پروفایل حذف شد.");
      router.refresh();
    } catch { setMessage("ارتباط برقرار نشد. دوباره تلاش کنید."); }
    finally { setBusy(false); }
  }

  async function logoutOthers() {
    setBusy(true); setMessage("");
    try {
      const r = await fetch(base + "/sessions", { method: "DELETE" });
      const body = await r.json().catch(() => ({}));
      if (!r.ok) { setMessage(body.message || "بستن نشست‌ها انجام نشد."); return; }
      setProfile((p) => p && { ...p, sessions: 1 });
      setConfirmLogout(false);
      setMessage(body.removed ? fa(body.removed) + " نشست دیگر بسته شد." : "نشست دیگری فعال نبود.");
    } catch { setMessage("ارتباط برقرار نشد. دوباره تلاش کنید."); }
    finally { setBusy(false); }
  }

  const displayName = profile?.name || fallbackName;
  const avatarSrc = preview || (profile?.hasAvatar ? base + "/avatar?v=" + profile.avatarVersion : "");
  const toggle = (key: "notifySms" | "notifyInApp" | "showMobile", title: string, hint: string) => settings && (
    <label className="profile-toggle">
      <span><strong>{title}</strong><small>{hint}</small></span>
      <input type="checkbox" role="switch" checked={settings[key]}
        onChange={(e) => setSettings({ ...settings, [key]: e.target.checked })} />
      <span className="profile-switch" aria-hidden />
    </label>
  );

  return (
    <div className="profile">
      <section className="profile-head">
        <div className="profile-avatar-wrap">
          <div className="profile-avatar">
            {avatarSrc ? <img src={avatarSrc} alt={"تصویر " + displayName} /> : <span aria-hidden>{initials(displayName)}</span>}
          </div>
          <button type="button" className="profile-avatar-edit" disabled={busy || !profile}
            aria-label={profile?.hasAvatar ? "تغییر تصویر پروفایل" : "افزودن تصویر پروفایل"}
            onClick={() => fileRef.current?.click()}>
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>
          </button>
          <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={upload} aria-label="انتخاب تصویر پروفایل" />
        </div>
        <div className="profile-head-info">
          <h2>{displayName}</h2>
          <p>{profile ? profile.roleTitle + " · " + profile.centerTitle : fallbackRole}</p>
          {profile && <bdi dir="ltr">@{profile.username}</bdi>}
        </div>
        {profile?.hasAvatar && (
          <button type="button" className="profile-ghost profile-remove-avatar" disabled={busy} onClick={removeAvatar}>حذف تصویر</button>
        )}
      </section>

      <div className="profile-tabs" role="tablist" aria-label="بخش‌های پروفایل">
        {tabs.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={tab === t.id}
            className={tab === t.id ? "active" : ""} onClick={() => { setTab(t.id); setMessage(""); }}>
            {t.title}
          </button>
        ))}
      </div>

      {message && <p className="profile-message" role="status">{message}</p>}
      {!profile && !message && <p className="profile-loading">در حال بارگذاری پروفایل…</p>}

      {profile && settings && tab === "info" && (
        <section className="card profile-panel" role="tabpanel">
          <h3>مشخصات شخصی</h3>
          <div className="profile-group">
            <label className="profile-row profile-row-field">
              <span className="profile-row-text"><strong>نام و نام خانوادگی</strong>
                {!profile.canEditName && <small>نام هنرجو در پروندهٔ رسمی ثبت شده و از اینجا تغییر نمی‌کند؛ برای اصلاح به دفتر مدرسه مراجعه کنید.</small>}
              </span>
              <input value={name} onChange={(e) => setName(e.target.value)} disabled={!profile.canEditName} maxLength={120} autoComplete="name" />
            </label>
            <div className="profile-row">
              <span className="profile-row-text"><strong>شماره موبایل</strong>
                <small>شمارهٔ موبایل را نمی‌توانید تغییر دهید؛ فقط مدیر سامانه می‌تواند آن را اصلاح کند.</small>
              </span>
              <span className="profile-row-value">
                <bdi dir="ltr">{profile.mobile || "ثبت نشده"}</bdi>
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
              </span>
            </div>
            <div className="profile-row">
              <span className="profile-row-text"><strong>نام کاربری</strong></span>
              <span className="profile-row-value"><bdi dir="ltr">@{profile.username}</bdi></span>
            </div>
            <div className="profile-row">
              <span className="profile-row-text"><strong>نقش و مرکز</strong></span>
              <span className="profile-row-value">{profile.roleTitle} · {profile.centerTitle}</span>
            </div>
          </div>
          <div className="profile-actions">
            <button type="button" disabled={busy} onClick={() => save()}>{busy ? "در حال ذخیره…" : "ذخیرهٔ مشخصات"}</button>
          </div>
        </section>
      )}

      {profile && tab === "security" && (
        <section className="card profile-panel profile-security" role="tabpanel">
          <PasswordForm center={center} />
        </section>
      )}

      {profile && settings && tab === "settings" && (
        <section className="card profile-panel" role="tabpanel">
          <h3>اعلان‌ها</h3>
          <div className="profile-toggles">
            {toggle("notifyInApp", "اعلان داخل سامانه", "نمایش اعلان‌ها در صندوق اعلان سامانه")}
            {toggle("notifySms", "پیامک", "ارسال پیامک برای اعلان‌های مهم به شمارهٔ موبایل شما")}
            <PushToggle center={center} prefOn={settings.notifyPush}
              onPref={(on) => { const next = { ...settings, notifyPush: on }; setSettings(next); save(next); }} />
          </div>
          <h3>نمایش</h3>
          <div className="profile-choice">
            <span><strong>تراکم رابط کاربری</strong><small>فشرده، فاصله‌ها و ارتفاع کنترل‌ها را کمتر می‌کند.</small></span>
            <div className="profile-segmented" role="radiogroup" aria-label="تراکم رابط کاربری">
              {([["comfortable", "راحت"], ["compact", "فشرده"]] as const).map(([value, title]) => (
                <button key={value} type="button" role="radio" aria-checked={settings.density === value}
                  className={settings.density === value ? "active" : ""}
                  onClick={() => {
                    setSettings({ ...settings, density: value });
                    document.querySelector(".workspace-shell")?.setAttribute("data-density", value);
                  }}>{title}</button>
              ))}
            </div>
          </div>
          <div className="profile-choice">
            <span><strong>نمایش تاریخ</strong><small>پیش‌نمایش امروز: {datePreview(settings.dateFormat)}</small></span>
            <div className="profile-segmented" role="radiogroup" aria-label="نمایش تاریخ">
              {([["jalali", "شمسی"], ["gregorian", "میلادی"], ["both", "هر دو"]] as const).map(([value, title]) => (
                <button key={value} type="button" role="radio" aria-checked={settings.dateFormat === value}
                  className={settings.dateFormat === value ? "active" : ""}
                  onClick={() => setSettings({ ...settings, dateFormat: value })}>{title}</button>
              ))}
            </div>
          </div>
          <h3>حریم خصوصی</h3>
          <div className="profile-toggles">
            {toggle("showMobile", "نمایش شماره موبایل به همکاران", "در فهرست کاربران مرکز، شمارهٔ شما برای دارندگان دسترسی مشاهدهٔ کاربران دیده می‌شود.")}
          </div>
          <div className="profile-actions">
            <button type="button" disabled={busy} onClick={() => save()}>{busy ? "در حال ذخیره…" : "ذخیرهٔ تنظیمات"}</button>
          </div>
        </section>
      )}

      {profile && tab === "sessions" && (
        <section className="card profile-panel" role="tabpanel">
          <h3>نشست‌های فعال</h3>
          <p className="profile-sessions-count">
            هم‌اکنون <strong>{fa(profile.sessions)}</strong> نشست فعال برای حساب شما وجود دارد
            {profile.sessions > 1 ? " (شامل این دستگاه)." : " (همین دستگاه)."}
          </p>
          <p>اگر دستگاهی را گم کرده‌اید یا به ورود مشکوکی شک دارید، همهٔ نشست‌های دیگر را ببندید؛ این دستگاه وارد می‌ماند.</p>
          <div className="profile-actions">
            {!confirmLogout ? (
              <button type="button" className="profile-danger" disabled={busy || profile.sessions < 2}
                onClick={() => setConfirmLogout(true)}>خروج از دستگاه‌های دیگر</button>
            ) : (
              <>
                <button type="button" className="profile-danger" disabled={busy} onClick={logoutOthers}>
                  {busy ? "در حال بستن…" : "بله، همهٔ نشست‌های دیگر بسته شود"}
                </button>
                <button type="button" className="profile-ghost" disabled={busy} onClick={() => setConfirmLogout(false)}>انصراف</button>
              </>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
