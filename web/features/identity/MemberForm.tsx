"use client";
import { useId, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import type { components } from "./schema";
import { PasswordForm } from "./PasswordForm";

type Models = components["schemas"];
type Props = {
  canEdit: boolean;
  center: string;
  member: Models["Member"];
  roles: Models["Choice"][];
  permissions: Models["Permission"][];
};
export function MemberForm({
  center,
  member,
  roles,
  permissions,
  canEdit,
}: Props) {
  const router = useRouter();
  const passwordId = useId();
  const [showPasswordForm, setShowPasswordForm] = useState(false);
  const [active, setActive] = useState(member.active);
  const [grants, setGrants] = useState(member.grants);
  const [category, setCategory] = useState(permissions[0]?.category || "");
  const [role, setRole] = useState(member.role);
  const [mobile, setMobile] = useState("");
  const [search, setSearch] = useState("");
  const categories = [...new Set(permissions.map((p) => p.category))];
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [stale, setStale] = useState(false);
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();

    const change: Models["AccessChange"] = {
      revision: member.revision,
      role,
      active,
      grants,
      ...(mobile.trim() ? { mobile: mobile.trim() } : {}),
    };
    setBusy(true);
    try {
      const response = await fetch(
        "/api/centers/" +
          encodeURIComponent(center) +
          "/members/" +
          encodeURIComponent(member.username),
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(change),
        },
      );
      if (!response.ok) {
        const error: Models["Error"] = await response.json();
        setMessage(error.message);
        setStale(response.status === 409);
        return;
      }
      setMessage("تغییرات ثبت شد.");
      router.refresh();
    } catch {
      setMessage("ارتباط برقرار نشد. اطلاعات را بازخوانی کنید.");
      setStale(true);
    } finally {
      setBusy(false);
    }
  }

  const inherited = roles.find((r) => r.code === role)?.grants || [];
  const visible = permissions.filter((p) =>
    search
      ? p.title.includes(search) || p.category.includes(search)
      : p.category === category,
  );
  return (
    <section className="access-panel">
      <div className="access-identity">
        <div className="access-avatar" aria-hidden>
          {member.name.charAt(0)}
        </div>
        <div className="access-name">
          <h2>{member.name}</h2>
          <span className="access-identity-meta">
            <bdi dir="ltr">@{member.username}</bdi>
            {member.mobile && <bdi dir="ltr">{member.mobile}</bdi>}
          </span>
        </div>
        <span className="access-status" data-active={active}>
          {active ? "عضویت فعال" : "عضویت غیرفعال"}
        </span>
        {canEdit && (
          <button
            type="button"
            className="access-password-action"
            aria-expanded={showPasswordForm}
            aria-controls={passwordId}
            onClick={() => setShowPasswordForm(!showPasswordForm)}
          >
            تغییر رمز عبور
            <span aria-hidden="true" />
          </button>
        )}
      </div>
      <div id={passwordId} hidden={!showPasswordForm}>
        {canEdit && showPasswordForm && (
          <PasswordForm center={center} username={member.username} />
        )}
      </div>
      <form aria-label={member.name} onSubmit={save}>
        <fieldset
          className="access-settings"
          disabled={!canEdit || busy || stale}
        >
          <label className="access-role">
            <span className="access-field-label">نقش در این مرکز</span>
            <select
              name="role"
              value={role}
              onChange={(e) => setRole(e.target.value)}
            >
              {roles.map((r) => (
                <option key={r.code} value={r.code}>
                  {r.title}
                </option>
              ))}
            </select>
          </label>
          <label className="access-role">
            <span className="access-field-label">شماره موبایل (فقط مدیر سامانه)</span>
            <input
              name="mobile"
              dir="ltr"
              inputMode="tel"
              autoComplete="off"
              placeholder={member.mobile || "09xxxxxxxxx"}
              value={mobile}
              onChange={(e) => setMobile(e.target.value)}
            />
            <small className="access-field-hint">خالی یعنی بدون تغییر؛ کاربر خودش نمی‌تواند شماره‌اش را عوض کند.</small>
          </label>
          <label className="access-activation">
            <input
              type="checkbox"
              name="active"
              checked={active}
              onChange={(e) => setActive(e.target.checked)}
            />
            <span className="access-activation-text">
              <strong>اجازهٔ ورود به مرکز</strong>
              <small>با غیرفعال کردن، نشست این عضو بسته می‌شود.</small>
            </span>
          </label>
        </fieldset>
        <div className="access-permission-heading">
          <div>
            <h3>اختیارهای کاربر</h3>
            <p>اختیارهای نقش به‌صورت خودکار اعمال می‌شوند.</p>
          </div>
          <span className="access-selected-count">
            {new Set([...inherited, ...grants]).size.toLocaleString("fa")} اختیار
            منتخب
          </span>
        </div>
        <label className="access-search">
          <span>جست‌وجوی مجوز</span>
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="جست‌وجو در عنوان اختیارها…"
          />
        </label>
        <div className="access-browser">
          <nav className="access-categories" aria-label="حوزه‌های دسترسی">
            {categories.map((c) => (
              <button
                type="button"
                className={category === c && !search ? "selected" : ""}
                aria-pressed={category === c && !search}
                key={c}
                onClick={() => {
                  setCategory(c);
                  setSearch("");
                }}
              >
                <span>{c}</span>
                <small>
                  {permissions
                    .filter((p) => p.category === c)
                    .length.toLocaleString("fa")}
                </small>
              </button>
            ))}
          </nav>
          <fieldset
            className="access-options"
            disabled={!canEdit || busy || stale}
          >
            <legend className="access-options-legend">
              {search ? "نتیجهٔ جست‌وجو" : category}
            </legend>
            <div className="access-options-head">
              <h4 aria-hidden="true">{search ? "نتیجهٔ جست‌وجو" : category}</h4>
              <button
                type="button"
                className="access-select-all"
                onClick={() => setGrants((values) => [...new Set([...values, ...visible.filter((p) => p.scope !== "system" && !inherited.includes(p.code)).map((p) => p.code)])])}
              >
                انتخاب همهٔ اختیارهای نمایشی
              </button>
            </div>
            {visible.length ? (
              <div className="access-option-list">
                {visible.map((p) => {
                  const fromRole = inherited.includes(p.code);
                  return (
                    <label
                      key={p.code}
                      data-source={
                        fromRole
                          ? "role"
                          : p.scope === "system"
                            ? "system"
                            : grants.includes(p.code)
                              ? "granted"
                              : "none"
                      }
                      className={
                        "access-option " +
                        (fromRole || grants.includes(p.code) ? "checked" : "")
                      }
                    >
                      <input
                        type="checkbox"
                        checked={fromRole || grants.includes(p.code)}
                        disabled={fromRole || p.scope === "system"}
                        onChange={() =>
                          setGrants((values) =>
                            values.includes(p.code)
                              ? values.filter((v) => v !== p.code)
                              : [...values, p.code],
                          )
                        }
                      />
                      <span className="access-option-text">
                        <strong>{p.title}</strong>
                        <small className="access-option-source">
                          {fromRole
                            ? "دریافت‌شده از نقش"
                            : p.scope === "assigned"
                              ? "محدود به رکوردهای مرتبط"
                              : p.scope === "system"
                                ? "ویژهٔ مدیر سامانه"
                                : "در محدودهٔ این مرکز"}
                        </small>
                      </span>
                      <em
                        className={
                          "access-option-state " +
                          (p.implemented ? "is-ready" : "is-future")
                        }
                      >
                        {p.implemented ? "آماده" : "فاز آینده"}
                      </em>
                    </label>
                  );
                })}
              </div>
            ) : (
              <p className="access-options-empty">اختیاری با این عبارت پیدا نشد.</p>
            )}
          </fieldset>
        </div>
        <div className="access-footer">
          <p role="status">
            {message || "تغییرات پس از ثبت روی دسترسی عضو اعمال می‌شوند."}
          </p>
          <div className="access-footer-actions">
            {stale && (
              <button
                type="button"
                className="access-reload"
                onClick={() => location.reload()}
              >
                بازخوانی اطلاعات
              </button>
            )}
            {canEdit && (
              <button type="submit" className="access-save" disabled={busy || stale}>
                {busy ? "در حال ثبت…" : "ثبت تغییرات"}
              </button>
            )}
          </div>
        </div>
      </form>
    </section>
  );
}
