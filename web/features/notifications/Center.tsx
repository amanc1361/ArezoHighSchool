"use client";
import { useSoftReload } from "../workspace/SoftReload";
import { ApprovalQueue } from "./ApprovalQueue";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useSearchParams } from "next/navigation";
import { SmsSettings } from "../identity/SmsSettings";
import { normalizeSearch } from "../workspace/search";
import { NavIcon } from "../workspace/NavIcon";
import { api, audiences, date, json, type Config, type Rule } from "./types";
import { TemplateField } from "./TemplateField";
import { DeliveryList } from "./DeliveryList";
import styles from "./notifications.module.css";
const clock = (m: number) =>
  `${Math.floor(m / 60)
    .toString()
    .padStart(2, "0")}:${(m % 60).toString().padStart(2, "0")}`;
const minute = (v: string) => {
  const [h, m] = v.split(":").map(Number);
  return h * 60 + m;
};
const days = [
  "یکشنبه",
  "دوشنبه",
  "سه‌شنبه",
  "چهارشنبه",
  "پنجشنبه",
  "جمعه",
  "شنبه",
];
export function NotificationCenter({
  center,
  smsAdmin,
  manageEvents,
  canApprove = false,
}: {
  center: string;
  smsAdmin: boolean;
  manageEvents: boolean;
  canApprove?: boolean;
}) {
  const softReload = useSoftReload();
  const root = `/api/centers/${encodeURIComponent(center)}/notifications`;
  const [rules, R] = useState<Rule[]>([]),
    [reportKind, setReportKind] = useState(""),
    [selected, S] = useState(""),
    [cfg, C] = useState<Config | null>(null),
    [search, Q] = useState(""),
    [filter, setFilter] = useState("all"),
    [busy, B] = useState(false),
    [loading, L] = useState(true),
    [error, E] = useState(""),
    [status, M] = useState(""),
    [stale, T] = useState(false),
    [uncertain, U] = useState(false),
    [preview, P] = useState<Record<string, string> | null>(null),
    [history, H] = useState<
      { revision: number; config: Config; createdAt: string; actor: string }[]
    >([]);
  const pending = useRef<{
      requestId: string;
      revision: number;
      config: Config;
    } | null>(null),
    errorRef = useRef<HTMLDivElement>(null),
    searchInput = useRef<HTMLInputElement>(null),
    heading = useRef<HTMLHeadingElement>(null);
  const rule = rules.find((r) => r.kind === selected),
    dirty =
      !!cfg && !!rule && JSON.stringify(cfg) !== JSON.stringify(rule.config);
  useEffect(() => {
    if (!manageEvents) return;
    const abort = new AbortController();
    api<Rule[]>(root + "/rules", { signal: abort.signal })
      .then(R)
      .catch((e) => {
        if (e.name !== "AbortError") E(e.message);
      })
      .finally(() => L(false));
    return () => abort.abort();
  }, [root, manageEvents]);
  useEffect(() => {
    if (!dirty && !uncertain) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, uncertain]);
  function fail(e: unknown) {
    E(
      e instanceof TypeError
        ? "پاسخ دریافت نشد؛ اگر ذخیره کرده‌اید، همان درخواست را پیگیری کنید."
        : e instanceof Error
          ? e.message
          : "خطای دریافت اطلاعات",
    );
    requestAnimationFrame(() => errorRef.current?.focus());
  }
  function change<K extends keyof Config>(key: K, value: Config[K]) {
    if (!cfg) return;
    C({ ...cfg, [key]: value });
    P(null);
    M("");
  }
  function select(r: Rule) {
    if (busy || uncertain) return;
    S(r.kind);
    C(r.config);
    H([]);
    P(null);
    E("");
    M("");
    T(false);
    pending.current = null;
    requestAnimationFrame(() => heading.current?.focus());
  }
  async function reload() {
    if (!rule || busy) return;
    if (
      (dirty || uncertain) &&
      !window.confirm(
        "نسخهٔ ثبت‌شده خوانده شود و تغییرات محلی کنار گذاشته شوند؟",
      )
    )
      return;
    B(true);
    try {
      const rows = await api<Rule[]>(root + "/rules");
      const next = rows.find((r) => r.kind === selected);
      R(rows);
      if (next) C(next.config);
      T(false);
      U(false);
      pending.current = null;
      P(null);
      E("");
      M("نسخهٔ ثبت‌شده بازخوانی شد.");
    } catch (e) {
      fail(e);
    } finally {
      B(false);
    }
  }
  async function save(e?: FormEvent) {
    e?.preventDefault();
    if (!rule || !cfg || stale) return;
    B(true);
    E("");
    const p = pending.current || {
      requestId: crypto.randomUUID(),
      revision: rule.revision,
      config: cfg,
    };
    pending.current = p;
    try {
      const result = await api<{ revision: number }>(
        root + "/rules/" + rule.kind,
        json("PUT", p),
      );
      R((rows) =>
        rows.map((r) =>
          r.kind === rule.kind
            ? { ...r, revision: result.revision, config: p.config }
            : r,
        ),
      );
      C(p.config);
      pending.current = null;
      U(false);
      M("تغییرات ذخیره شد.");
      requestAnimationFrame(() => heading.current?.focus());
      H([]);
    } catch (e) {
      if ((e as { status?: number }).status === 409) {
        T(true);
        pending.current = null;
        U(false);
      } else if (
        e instanceof TypeError ||
        ((e as { status?: number }).status || 0) >= 500
      ) {
        U(true);
      } else pending.current = null;
      fail(e);
    } finally {
      B(false);
    }
  }
  async function showPreview() {
    if (!rule || !cfg) return;
    B(true);
    E("");
    try {
      P(
        await api<Record<string, string>>(
          root + "/rules/" + rule.kind + "/preview",
          json("POST", cfg),
        ),
      );
      M("");
      requestAnimationFrame(() =>
        document.getElementById("message-preview")?.focus(),
      );
    } catch (e) {
      fail(e);
    } finally {
      B(false);
    }
  }
  async function showHistory() {
    if (!rule) return;
    B(true);
    try {
      H(await api(root + "/rules/" + rule.kind + "/history"));
      M(rule.revision ? "" : "هنوز تغییری ثبت نشده است.");
      requestAnimationFrame(() =>
        document.getElementById("message-history")?.focus(),
      );
    } catch (e) {
      fail(e);
    } finally {
      B(false);
    }
  }
  function backToList() {
    if (
      busy ||
      uncertain ||
      (dirty && !window.confirm("تغییرات ذخیره نشده کنار گذاشته شوند؟"))
    )
      return;
    const previous = selected;
    S("");
    C(null);
    E("");
    M("");
    requestAnimationFrame(() => {
      const row = document.getElementById("event-" + previous);
      (row ?? searchInput.current)?.focus();
    });
  }
  function resetFilters() {
    Q("");
    setFilter("all");
    searchInput.current?.focus();
  }
  const term = normalizeSearch(search);
  const filtered = rules.filter(({ title, category, config }) => {
    if (
      term &&
      ![title, category].some((label) => normalizeSearch(label).includes(term))
    )
      return false;
    if (filter === "all") return true;
    if (filter === "disabled") return !config.enabled;
    if (!config.enabled) return false;
    if (filter === "enabled") return true;
    if (filter === "both")
      return (
        config.channels.length > 1
      );
    return config.channels.includes(filter);
  });
  const filtering = filter !== "all" || !!search;
  const sections = [
    ...(canApprove ? [["approvals", "در انتظار تأیید"]] : []),
    ...(manageEvents
      ? [
          ["rules", "رویدادها"],
          ["deliveries", "گزارش ارسال"],
        ]
      : []),
    ...(smsAdmin || manageEvents ? [["gateway", "تنظیمات پنل پیامک"]] : []),
    ["inbox", "صندوق من"],
  ];
  const requested = useSearchParams().get("view");
  const view =
    sections.find(([key]) => key === requested)?.[0] ?? sections[0][0];

  function switchView(key: string) {
    if (key === view) return;
    const url = new URL(window.location.href);
    url.searchParams.set("view", key);
    window.history.pushState(null, "", url);
  }

  return (
    <div className={styles.center}>
      <nav className={styles.tabs} aria-label="مدیریت پیام">
        {sections.map(([key, label]) => (
          <button
            type="button"
            key={key}
            aria-pressed={view === key}
            onClick={() => switchView(key)}
          >
            {label}
          </button>
        ))}
      </nav>
      {smsAdmin && (
        <div hidden={view !== "gateway"}>
          <SmsSettings />
        </div>
      )}
      {view === "gateway" && !smsAdmin && (
        <section className={styles.editor}>
          <h2>تنظیمات پنل پیامک</h2>
          <p>ویرایش سرویس ارسال، خط پیامک، الگوی کد ورود و کلید API با حساب مدیر تعیین‌شده برای پنل پیامک انجام می‌شود.</p>
        </section>
      )}
      {canApprove && <div hidden={view !== "approvals"}><ApprovalQueue center={center} /></div>}
      {view === "inbox" && <DeliveryList center={center} />}
      {view === "deliveries" && (
        <DeliveryList
          center={center}
          admin
          rules={rules}
          kind={reportKind}
          onKindChange={setReportKind}
        />
      )}
      <div hidden={view !== "rules"}>
        <div ref={errorRef} tabIndex={-1}>
          {error && (
            <p role="alert" className={styles.notice}>
              {error}
            </p>
          )}
        </div>
        <p role="status" className={styles.status}>
          {status}
        </p>
        {loading ? (
          <p>در حال دریافت رویدادها…</p>
        ) : !rules.length ? (
          <div className={styles.empty}>
            <p>فهرست رویدادها دریافت نشد.</p>
            <button type="button" onClick={() => softReload()}>
              تلاش دوباره
            </button>
          </div>
        ) : (
          <>
            {!rule && (
              <div className={styles.directory}>
                <div className={styles.toolbar}>
                  <input
                    ref={searchInput}
                    type="search"
                    aria-label="جست‌وجوی رویداد"
                    placeholder="جست‌وجوی رویداد یا دسته"
                    value={search}
                    onChange={(e) => Q(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") Q("");
                    }}
                  />
                  <select
                    aria-label="وضعیت و روش ارسال"
                    value={filter}
                    onChange={(event) => setFilter(event.target.value)}
                  >
                    <option value="all">همهٔ رویدادها</option>
                    <option value="enabled">فعال‌ها</option>
                    <option value="sms">پیامک فعال</option>
                    <option value="inapp">اعلان داخلی فعال</option>
                    <option value="push">پوش فعال</option>
                    <option value="both">چند کانال فعال</option>
                    <option value="disabled">غیرفعال‌ها</option>
                  </select>
                </div>
                <div className={styles.summary}>
                  <span role="status">
                    {filtering
                      ? `${filtered.length.toLocaleString("fa-IR")} از ${rules.length.toLocaleString("fa-IR")} رویداد`
                      : `${rules.length.toLocaleString("fa-IR")} رویداد، ${rules.filter((r) => r.config.enabled).length.toLocaleString("fa-IR")} فعال`}
                  </span>
                  {filtering && filtered.length > 0 && (
                    <button type="button" onClick={resetFilters}>
                      پاک کردن فیلترها
                    </button>
                  )}
                </div>
                {[...new Set(filtered.map((r) => r.category))].map(
                  (category) => (
                    <section key={category} className={styles.category}>
                      <h2>{category}</h2>
                      {filtered
                        .filter((r) => r.category === category)
                        .map((r) => (
                          <button
                            key={r.kind}
                            id={"event-" + r.kind}
                            className={styles.eventRow}
                            type="button"
                            onClick={() => select(r)}
                          >
                            <strong>
                              {r.title}
                              {r.config.enabled && (
                                <small>
                                  {r.config.audiences
                                    .map((key) => audiences[key])
                                    .join("، ")}
                                </small>
                              )}
                            </strong>
                            <span data-enabled={r.config.enabled}>
                              {r.config.enabled
                                ? r.config.channels
                                    .map((key) =>
                                      key === "sms" ? "پیامک" : key === "push" ? "پوش" : "اعلان داخلی",
                                    )
                                    .join(" و ")
                                : "غیرفعال"}
                            </span>
                            <NavIcon name="chevron" />
                          </button>
                        ))}
                    </section>
                  ),
                )}
                {!filtered.length && (
                  <div className={styles.empty}>
                    <p>
                      {!term && filter === "enabled"
                        ? "هنوز رویدادی را فعال نکرده‌اید."
                        : "رویدادی با این شرایط پیدا نشد. نام یا روش ارسال را تغییر دهید."}
                    </p>
                    <button type="button" onClick={resetFilters}>
                      نمایش همهٔ رویدادها
                    </button>
                  </div>
                )}
              </div>
            )}
            {cfg && rule && (
              <div className={styles.editor}>
                <div className={styles.editorLinks}>
                  <button
                    className={styles.back}
                    type="button"
                    disabled={busy || uncertain}
                    onClick={backToList}
                  >
                    <NavIcon name="chevron" />
                    همهٔ رویدادها
                  </button>
                  <button
                    type="button"
                    className={styles.back}
                    onClick={() => {
                      setReportKind(rule.kind);
                      switchView("deliveries");
                      requestAnimationFrame(() =>
                        document.getElementById("delivery-kind")?.focus(),
                      );
                    }}
                  >
                    گزارش این رویداد
                  </button>
                </div>
                <div className={styles.ruleHeading}>
                  <div>
                    <h2 ref={heading} tabIndex={-1}>
                      {rule.title}
                    </h2>
                    <p>
                      {rule.revision
                        ? "نسخهٔ " + rule.revision.toLocaleString("fa-IR")
                        : "تنظیمات اولیه"}
                      {dirty
                        ? " · تغییر ذخیره‌نشده"
                        : rule.revision
                          ? " · ذخیره‌شده"
                          : ""}
                    </p>
                  </div>
                  {(stale || uncertain) && (
                    <button type="button" disabled={busy} onClick={reload}>
                      بازخوانی نسخهٔ ثبت‌شده
                    </button>
                  )}
                </div>
                {stale && (
                  <p className={styles.notice}>
                    مدیر دیگری این تنظیمات را تغییر داده است. ورودی شما حفظ شده؛
                    برای ادامه نسخهٔ ثبت‌شده را بازخوانی کنید.
                  </p>
                )}
                {uncertain && (
                  <div className={styles.notice}>
                    <p>نتیجهٔ ذخیره نامشخص است؛ فرم تا تعیین نتیجه قفل است.</p>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => save()}
                    >
                      پیگیری همان درخواست ذخیره
                    </button>
                  </div>
                )}
                <form
                  key={rule.kind}
                  onSubmit={save}
                  aria-label="تنظیم پیام رویداد"
                >
                  <fieldset
                    disabled={busy || stale || uncertain}
                    className={styles.formbody}
                  >
                    <legend className={styles.sr}>تنظیمات {rule.title}</legend>
                    <label className={styles.activation}>
                      <input
                        name="enabled"
                        type="checkbox"
                        checked={cfg.enabled}
                        onChange={(e) => change("enabled", e.target.checked)}
                      />
                      <strong>ارسال خودکار برای این رویداد</strong>
                    </label>
                    <label className={styles.check}>
                      <input type="checkbox" checked={!!cfg.requiresApproval} onChange={(e) => change("requiresApproval", e.target.checked)} />
                      ارسال پیام نیازمند تأیید کاربر دارای اختیار «تأیید پیام» باشد.
                    </label>
                    <p className={styles.muted}>
                      تغییرات برای رویدادهای بعدی اعمال می‌شود. با ذخیره،
                      پیام‌های در صف این رویداد لغو می‌شوند.
                    </p>
                    <div className={styles.twocol}>
                      <fieldset>
                        <legend>کانال‌های ارسال</legend>
                        {[
                          ["inapp", "اعلان داخل برنامه"],
                          ["push", "اعلان مرورگر (پوش)"],
                          ["sms", "پیامک"],
                        ].map(([key, title]) => (
                          <label className={styles.check} key={key}>
                            <input
                              name="channels"
                              type="checkbox"
                              checked={cfg.channels.includes(key)}
                              onChange={(e) =>
                                change(
                                  "channels",
                                  e.target.checked
                                    ? [...cfg.channels, key]
                                    : cfg.channels.filter((c) => c !== key),
                                )
                              }
                            />
                            {title}
                          </label>
                        ))}
                      </fieldset>
                      <fieldset className={styles.recipients}>
                        <legend>مخاطبان رویداد</legend>
                        {Object.entries(audiences)
                          .filter(([key]) => {
                            const taskAudience =
                              key === "owner" || key === "helper";
                            if (rule.scope === "tuition")
                              return key === "student";
                            if (rule.scope === "task") return taskAudience;
                            if (rule.scope === "exam")
                              return key === "student" || key === "admin";
                            return !taskAudience;
                          })
                          .map(([key, title]) => (
                            <label className={styles.check} key={key}>
                              <input
                                name="audiences"
                                type="checkbox"
                                checked={cfg.audiences.includes(key)}
                                onChange={(e) =>
                                  change(
                                    "audiences",
                                    e.target.checked
                                      ? [...cfg.audiences, key]
                                      : cfg.audiences.filter((c) => c !== key),
                                  )
                                }
                              />
                              {title}
                            </label>
                          ))}
                      </fieldset>
                    </div>
                    {cfg.audiences.includes("guardian") && (
                      <p className={styles.muted}>
                        فقط اولیای دارای دسترسی معتبر پیام دریافت می‌کنند.
                      </p>
                    )}
                    {rule.kind === "attendance.finalized" && (
                      <fieldset>
                        <legend>وضعیت‌های هنرجو برای این اعلان</legend>
                        <div className={styles.days}>
                          {[
                            ["present", "حاضر"],
                            ["absent", "غایب"],
                            ["late", "با تأخیر"],
                            ["excused", "غیبت موجه"],
                          ].map(([key, title]) => (
                            <label key={key} className={styles.check}>
                              <input
                                name="attendanceStatuses"
                                type="checkbox"
                                checked={cfg.attendanceStatuses.includes(key)}
                                onChange={(e) =>
                                  change(
                                    "attendanceStatuses",
                                    e.target.checked
                                      ? [...cfg.attendanceStatuses, key]
                                      : cfg.attendanceStatuses.filter(
                                          (s) => s !== key,
                                        ),
                                  )
                                }
                              />
                              {title}
                            </label>
                          ))}
                        </div>
                        <p className={styles.muted}>
                          این فیلتر فقط هنرجو و ولی را محدود می‌کند؛ اعلان دبیر
                          و مدیر دربارهٔ کل دفتر است.
                        </p>
                      </fieldset>
                    )}
                    <details className={styles.settings}>
                      <summary>متن اعلان و پیامک</summary>
                      <div className={styles.settingFields}>
                        <p className={styles.muted}>
                          در هر کادر، نشانگر را در محل دلخواه بگذارید و از «درج
                          متغیر» نام مرکز، نام رویداد یا زمان آن را انتخاب کنید.
                        </p>
                        <TemplateField
                          name="title"
                          label="عنوان اعلان"
                          value={cfg.title}
                          limit={120}
                          onChange={(value) => change("title", value)}
                        />
                        <TemplateField
                          name="body"
                          label="متن اعلان داخل برنامه"
                          value={cfg.body}
                          limit={2000}
                          onChange={(value) => change("body", value)}
                        />
                        <TemplateField
                          name="sms"
                          label="متن پیامک"
                          value={cfg.sms}
                          limit={480}
                          onChange={(value) => change("sms", value)}
                        />
                        <p className={styles.muted}>
                          طول پیامک پس از جایگزینی متغیرها تغییر می‌کند. هزینه
                          به تعداد بخش‌های پیامک بستگی دارد.
                        </p>
                      </div>
                    </details>
                    <details className={styles.settings}>
                      <summary>
                        زمان‌بندی و تلاش مجدد
                        <small>
                          {cfg.weekdays.length === 7
                            ? "همهٔ روزها"
                            : cfg.weekdays.length.toLocaleString("fa-IR") +
                              " روز در هفته"}{" "}
                          ·{" "}
                          {cfg.delayMinutes
                            ? cfg.delayMinutes.toLocaleString("fa-IR") +
                              " دقیقه تأخیر"
                            : "بدون تأخیر اولیه"}
                        </small>
                      </summary>
                      <div className={styles.settingFields}>
                        <div className={styles.twocol}>
                          <label htmlFor="notice-delay">
                            تأخیر پس از رویداد (دقیقه)
                            <input
                              id="notice-delay"
                              name="delayMinutes"
                              type="number"
                              min={0}
                              max={10080}
                              required
                              value={cfg.delayMinutes}
                              onChange={(e) =>
                                change("delayMinutes", Number(e.target.value))
                              }
                            />
                          </label>
                          <label htmlFor="notice-expiry">
                            مهلت اعتبار (ساعت از رویداد)
                            <input
                              id="notice-expiry"
                              name="expireHours"
                              type="number"
                              min={1}
                              max={168}
                              required
                              value={cfg.expireHours}
                              onChange={(e) =>
                                change("expireHours", Number(e.target.value))
                              }
                            />
                          </label>
                          <label htmlFor="quiet-start">
                            شروع ساعت سکوت
                            <input
                              id="quiet-start"
                              name="quietStart"
                              type="time"
                              required
                              value={clock(cfg.quietStart)}
                              onChange={(e) =>
                                change("quietStart", minute(e.target.value))
                              }
                            />
                          </label>
                          <label htmlFor="quiet-end">
                            پایان ساعت سکوت
                            <input
                              id="quiet-end"
                              name="quietEnd"
                              type="time"
                              required
                              value={clock(cfg.quietEnd)}
                              onChange={(e) =>
                                change("quietEnd", minute(e.target.value))
                              }
                            />
                          </label>
                        </div>
                        <p className={styles.muted}>
                          ساعت‌ها و روزها طبق منطقهٔ زمانی مرکز هستند. شروع و
                          پایان یکسان یعنی بدون ساعت سکوت؛ بازه می‌تواند از
                          نیمه‌شب عبور کند.
                        </p>
                        <fieldset>
                          <legend>روزهای مجاز ارسال</legend>
                          <div className={styles.days}>
                            {[6, 0, 1, 2, 3, 4, 5].map((day) => (
                              <label key={day} className={styles.check}>
                                <input
                                  name="weekdays"
                                  type="checkbox"
                                  checked={cfg.weekdays.includes(day)}
                                  onChange={(e) =>
                                    change(
                                      "weekdays",
                                      e.target.checked
                                        ? [...cfg.weekdays, day]
                                        : cfg.weekdays.filter((d) => d !== day),
                                    )
                                  }
                                />
                                {days[day]}
                              </label>
                            ))}
                          </div>
                        </fieldset>
                        <label htmlFor="notice-attempts">
                          حداکثر دفعات تلاش برای ارسال پیامک
                          <input
                            id="notice-attempts"
                            name="maxAttempts"
                            type="number"
                            min={1}
                            max={5}
                            required
                            value={cfg.maxAttempts}
                            onChange={(e) =>
                              change("maxAttempts", Number(e.target.value))
                            }
                          />
                        </label>
                        <p className={styles.muted}>
                          پاسخ نامطمئن خودکار تکرار نمی‌شود. پذیرش توسط سرویس به
                          معنی تحویل به گوشی نیست. کانال داخل برنامه مستقل از
                          شکست پیامک کار می‌کند.
                        </p>
                      </div>
                    </details>
                    <div className={styles.actions}>
                      <button type="submit" disabled={!dirty}>
                        ذخیرهٔ تغییرات
                      </button>
                      <button
                        type="button"
                        className="button-secondary"
                        onClick={showPreview}
                      >
                        پیش‌نمایش بدون ارسال
                      </button>
                      <button
                        type="button"
                        className="button-secondary"
                        onClick={showHistory}
                      >
                        سابقهٔ نسخه‌ها
                      </button>
                    </div>
                  </fieldset>
                </form>
                {preview && (
                  <section
                    tabIndex={-1}
                    id="message-preview"
                    className={styles.preview}
                    aria-label="پیش‌نمایش پیام"
                  >
                    <h3>پیش‌نمایش پیام</h3>
                    <p className={styles.muted}>
                      این نمونه برای کسی ارسال نشده است.
                    </p>
                    <div className={styles.samples}>
                      {cfg.channels.includes("inapp") && (
                        <div>
                          <h4>اعلان داخل برنامه</h4>
                          <strong>{preview.title}</strong>
                          <p>{preview.body}</p>
                        </div>
                      )}
                      {cfg.channels.includes("sms") && (
                        <div>
                          <h4>پیامک</h4>
                          <p>{preview.sms}</p>
                          <small>
                            {Array.from(preview.sms).length.toLocaleString(
                              "fa-IR",
                            )}{" "}
                            نویسه در این نمونه
                          </small>
                        </div>
                      )}
                    </div>
                    <p>
                      مخاطبان انتخاب‌شده —{" "}
                      {cfg.audiences.map((key) => audiences[key]).join("، ")}
                    </p>
                    <p>
                      نخستین زمان مجاز در این نمونه به وقت تهران —{" "}
                      {date(preview.dueAt)}
                    </p>
                    {!cfg.enabled && (
                      <strong>ارسال خودکار این رویداد خاموش است.</strong>
                    )}
                  </section>
                )}
                {history.length > 0 && (
                  <section
                    tabIndex={-1}
                    id="message-history"
                    className={styles.history}
                  >
                    <h3>سابقهٔ تغییرات</h3>
                    <ul>
                      {history.map((row) => (
                        <li key={row.revision}>
                          <div>
                            <strong>
                              نسخهٔ {row.revision.toLocaleString("fa-IR")}
                            </strong>
                            <p>
                              {row.actor} · {date(row.createdAt)}
                            </p>
                          </div>
                          <button
                            type="button"
                            disabled={busy || stale || uncertain}
                            onClick={() => {
                              C(row.config);
                              P(null);
                              M(
                                "نسخهٔ قبلی در فرم قرار گرفت. برای اعمال آن، تغییرات را ذخیره کنید.",
                              );
                            }}
                          >
                            استفاده از نسخهٔ{" "}
                            {row.revision.toLocaleString("fa-IR")}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
