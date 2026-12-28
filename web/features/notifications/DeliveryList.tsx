"use client";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  api,
  audiences,
  date,
  json,
  states,
  type Delivery,
  type Page,
  type Rule,
} from "./types";
import styles from "./notifications.module.css";
const pageSize = 30;

function PageControls({
  page,
  count,
  busy,
  onMove,
  location,
}: {
  page: number;
  count: number;
  busy: boolean;
  onMove: (page: number) => void;
  location: string;
}) {
  return (
    <nav
      className={styles.pagination}
      aria-label={"صفحه‌بندی " + location + " فهرست"}
    >
      <button
        type="button"
        disabled={page === 1 || busy}
        onClick={() => onMove(page - 1)}
      >
        صفحهٔ قبل
      </button>
      <span aria-current="page">
        {page.toLocaleString("fa-IR")} از {count.toLocaleString("fa-IR")}
      </span>
      <button
        type="button"
        disabled={page >= count || busy}
        onClick={() => onMove(page + 1)}
      >
        صفحهٔ بعد
      </button>
    </nav>
  );
}

export function DeliveryList({
  center,
  admin = false,
  rules = [],
  kind = "",
  onKindChange,
}: {
  center: string;
  admin?: boolean;
  rules?: Rule[];
  kind?: string;
  onKindChange?: (kind: string) => void;
}) {
  const root = `/api/centers/${encodeURIComponent(center)}/notifications`;
  const [data, D] = useState<Page | null>(null),
    [page, P] = useState(1),
    [state, S] = useState(""),
    [channel, C] = useState(""),
    [refresh, R] = useState(0),
    [error, E] = useState(""),
    [busy, B] = useState(false),
    [message, M] = useState("");
  const filter = new URLSearchParams({ kind, state, channel }).toString();
  const filtered = Boolean(kind || state || channel);
  const results = useRef<HTMLParagraphElement>(null);
  const moving = useRef(false);
  useEffect(() => {
    if (moving.current && data) {
      moving.current = false;
      results.current?.focus();
    }
  }, [data]);
  const pageCount = Math.ceil((data?.total ?? 0) / pageSize);
  function moveTo(next: number) {
    moving.current = true;
    P(next);
  }
  const pager = { page, count: pageCount, busy, onMove: moveTo };
  const actions = useRef(
    new Map<
      string,
      {
        requestId: string;
        action: string;
        reason: string;
        expectedAt: string;
        confirmUncertain: boolean;
      }
    >(),
  );
  useEffect(() => {
    const abort = new AbortController();
    D(null);
    E("");
    api<Page>(
      root + `/${admin ? "deliveries" : "inbox"}?page=${page}&${filter}`,
      { signal: abort.signal },
    )
      .then((result) => {
        if (abort.signal.aborted) return;
        if (!result.items.length && page > 1) {
          moveTo(
            Math.max(1, Math.min(page - 1, Math.ceil(result.total / pageSize))),
          );
          return;
        }
        D(result);
      })
      .catch((e) => {
        if (e.name !== "AbortError") E(e.message);
      });
    return () => abort.abort();
  }, [root, admin, page, filter, refresh]);
  async function act(
    e: FormEvent<HTMLFormElement>,
    item: Delivery,
    action: string,
  ) {
    e.preventDefault();
    const fields = new FormData(e.currentTarget);
    B(true);
    E("");
    const p = actions.current.get(item.id) || {
      requestId: crypto.randomUUID(),
      action,
      reason: String(fields.get("reason") || ""),
      expectedAt: item.updatedAt,
      confirmUncertain: fields.get("confirm") === "on",
    };
    actions.current.set(item.id, p);
    try {
      await api(root + "/deliveries/" + item.id, json("POST", p));
      actions.current.delete(item.id);
      M("فرمان ثبت شد؛ پردازشگر پیش از ارسال، اعتبار را دوباره بررسی می‌کند.");
      R((r) => r + 1);
    } catch (e) {
      if (!(e instanceof TypeError)) actions.current.delete(item.id);
      E(
        e instanceof TypeError
          ? "پاسخ فرمان مشخص نیست؛ برای پیگیری، همان دکمه را دوباره بزنید."
          : (e as Error).message,
      );
    } finally {
      B(false);
    }
  }
  async function read(item: Delivery) {
    B(true);
    try {
      await api(root + "/inbox/" + item.id + "/read", { method: "POST" });
      R((r) => r + 1);
    } catch (e) {
      E((e as Error).message);
    } finally {
      B(false);
    }
  }
  return (
    <section className={styles.deliveries}>
      <div className={styles.ruleHeading}>
        <div>
          {admin ? (
            <h2>صف و تاریخچهٔ ارسال</h2>
          ) : (
            <div
              className={styles.queueTools}
              role="group"
              aria-label="نمایش پیام‌ها"
            >
              {[
                ["", "همه"],
                ["unread", "خوانده‌نشده‌ها"],
              ].map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={state === value}
                  onClick={() => {
                    S(value);
                    P(1);
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>
        <button type="button" disabled={busy} onClick={() => R((r) => r + 1)}>
          به‌روزرسانی
        </button>
      </div>
      {admin && (
        <div>
          <div className={styles.queueTools}>
            <button
              type="button"
              aria-pressed={state === "attention"}
              onClick={() => {
                S(state === "attention" ? "" : "attention");
                P(1);
              }}
            >
              ارسال‌های نیازمند پیگیری
            </button>
            {filtered && (
              <button
                type="button"
                onClick={() => {
                  onKindChange?.("");
                  S("");
                  C("");
                  P(1);
                }}
              >
                پاک کردن فیلترها
              </button>
            )}
          </div>
          <div
            role="group"
            className={styles.filters}
            aria-label="فیلتر تاریخچهٔ ارسال"
          >
            <label htmlFor="delivery-kind">
              رویداد
              <select
                id="delivery-kind"
                value={kind}
                onChange={(e) => {
                  onKindChange?.(e.target.value);
                  P(1);
                }}
              >
                <option value="">همهٔ رویدادها</option>
                {rules.map((r) => (
                  <option key={r.kind} value={r.kind}>
                    {r.title}
                  </option>
                ))}
              </select>
            </label>
            <label htmlFor="delivery-state">
              وضعیت
              <select
                id="delivery-state"
                value={state}
                onChange={(e) => {
                  S(e.target.value);
                  P(1);
                }}
              >
                <option value="">همهٔ وضعیت‌ها</option>
                <option value="attention">نیازمند پیگیری</option>
                {Object.entries(states).map(([v, t]) => (
                  <option key={v} value={v}>
                    {t}
                  </option>
                ))}
              </select>
            </label>
            <label htmlFor="delivery-channel">
              کانال
              <select
                id="delivery-channel"
                value={channel}
                onChange={(e) => {
                  C(e.target.value);
                  P(1);
                }}
              >
                <option value="">همهٔ کانال‌ها</option>
                <option value="inapp">داخل برنامه</option>
                <option value="sms">پیامک</option>
                <option value="push">پوش</option>
              </select>
            </label>
          </div>
        </div>
      )}
      {error && (
        <div role="alert" className={styles.notice}>
          <p>{error}</p>
          <button type="button" onClick={() => R((r) => r + 1)}>
            تلاش دوباره
          </button>
        </div>
      )}
      <p role="status">{message}</p>
      {!data && !error && (
        <p>
          {admin ? "در حال دریافت گزارش ارسال…" : "در حال دریافت اعلان‌ها…"}
        </p>
      )}
      {data && (
        <>
          <div className={styles.resultBar}>
            <p
              ref={results}
              tabIndex={-1}
              aria-live="polite"
              className={styles.muted}
            >
              {pageCount > 1 &&
                `${((page - 1) * pageSize + 1).toLocaleString("fa-IR")} تا ${((page - 1) * pageSize + data.items.length).toLocaleString("fa-IR")} از `}
              {data.total.toLocaleString("fa-IR")} {admin ? "ارسال" : "اعلان"}
            </p>
            {pageCount > 1 && <PageControls {...pager} location="بالای" />}
          </div>
          {!data.items.length ? (
            <div className={styles.empty}>
              <h3>
                {admin
                  ? "ارسالی در این محدوده نیست"
                  : state === "unread"
                    ? "پیام خوانده‌نشده‌ای ندارید"
                    : "هنوز اعلانی ندارید"}
              </h3>
              <p>
                {admin
                  ? filtered
                    ? "با این فیلترها ارسالی پیدا نشد. برای دیدن همهٔ ارسال‌ها فیلترها را پاک کنید."
                    : "قواعد فعال فقط برای رویدادهای تازه، ارسال می‌سازند. اگر رویداد تازه‌ای ثبت شده، وضعیت پردازشگر و فیلترها را بررسی کنید."
                  : state === "unread"
                    ? "برای مرور پیام‌های قبلی، «همه» را انتخاب کنید."
                    : "پیام‌های تازهٔ شما اینجا نمایش داده می‌شوند."}
              </p>
            </div>
          ) : (
            <ul className={styles.feed}>
              {data.items.map((item) => (
                <li
                  key={item.id}
                  data-state={item.state}
                  className={!item.read && !admin ? styles.unread : ""}
                >
                  <div className={styles.rowhead}>
                    <h3>{admin ? item.recipient : item.title}</h3>
                    <span className={styles.badge}>
                      {admin
                        ? states[item.state]
                        : item.read
                          ? "خوانده‌شده"
                          : "خوانده‌نشده"}
                    </span>
                  </div>
                  {!admin && <p className={styles.message}>{item.body}</p>}
                  {!admin && (
                    <div className={styles.source}>
                      {item.subject && <p>هنرجو: {item.subject}</p>}
                      <Link href={item.sourceUrl}>
                        مشاهدهٔ بخش مرتبط با اعلان
                      </Link>
                    </div>
                  )}
                  <p className={styles.muted}>
                    {item.eventTitle} ·{" "}
                    {item.channel === "sms" ? "پیامک" : item.channel === "push" ? "پوش" : "داخل برنامه"} ·{" "}
                    {date(item.updatedAt)}
                  </p>
                  {admin ? (
                    <>
                      <p>
                        {audiences[item.audience]}
                        {item.subject ? ` · هنرجو: ${item.subject}` : ""}
                      </p>
                      {item.detail && (
                        <p className={styles.deliveryDetail}>{item.detail}</p>
                      )}
                      <details>
                        <summary>متن و جزئیات ارسال</summary>
                        <strong>{item.title}</strong>
                        <p className={styles.message}>{item.body}</p>
                        <p>
                          {item.attempts.toLocaleString("fa-IR")} تلاش · زمان
                          مجاز: {date(item.dueAt)}
                        </p>
                        {item.providerId && (
                          <p>
                            شناسهٔ سرویس: <bdi>{item.providerId}</bdi>
                          </p>
                        )}
                      </details>
                      {["pending", "blocked", "failed", "uncertain"].includes(
                        item.state,
                      ) && (
                        <details>
                          <summary>
                            {item.state === "pending"
                              ? "لغو ارسال منتظر"
                              : "بررسی و تلاش مجدد"}
                          </summary>
                          <form
                            onSubmit={(e) =>
                              act(
                                e,
                                item,
                                item.state === "pending" ? "cancel" : "retry",
                              )
                            }
                            className={styles.actionform}
                          >
                            <label htmlFor={"reason-" + item.id}>
                              دلیل فرمان
                              <input
                                id={"reason-" + item.id}
                                name="reason"
                                required
                                minLength={3}
                                maxLength={500}
                              />
                            </label>
                            {item.state === "uncertain" && (
                              <label className={styles.check}>
                                <input
                                  name="confirm"
                                  type="checkbox"
                                  required
                                />
                                وضعیت سرویس را بررسی کرده‌ام و احتمال پیامک
                                تکراری را می‌پذیرم.
                              </label>
                            )}
                            <button disabled={busy}>
                              {item.state === "pending"
                                ? "لغو این ارسال"
                                : "ثبت تلاش مجدد"}
                            </button>
                          </form>
                        </details>
                      )}
                    </>
                  ) : (
                    !item.read && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => read(item)}
                      >
                        علامت‌گذاری به‌عنوان خوانده‌شده
                      </button>
                    )
                  )}
                </li>
              ))}
            </ul>
          )}
          {pageCount > 1 && <PageControls {...pager} location="پایین" />}
        </>
      )}
    </section>
  );
}
