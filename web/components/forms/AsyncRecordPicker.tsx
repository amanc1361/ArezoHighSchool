"use client";
import { useEffect, useId, useRef, useState } from "react";
import { AnchoredPopover } from "../overlays/AnchoredPopover";
import "./record-picker.css";
export type RecordChoice = {
  id: string;
  title: string;
  active: boolean;
  detail?: string;
  code?: string;
};
export function AsyncRecordPicker<T extends RecordChoice>({
  endpoint,
  label,
  value,
  selectedTitle,
  onChange,
  disabled = false,
  allowInactive = false,
  hideLabel = false,
}: {
  endpoint: string;
  label: string;
  value: string;
  selectedTitle?: string;
  onChange: (item: T) => void;
  disabled?: boolean;
  allowInactive?: boolean;
  hideLabel?: boolean;
}) {
  const id = useId(),
    trigger = useRef<HTMLButtonElement>(null),
    [open, O] = useState(false),
    [search, S] = useState(""),
    [page, P] = useState(1),
    [data, D] = useState<{
      items: T[];
      total: number;
      pageSize: number;
    } | null>(null),
    [error, E] = useState(""),
    [retry, R] = useState(0),
    [chosen, C] = useState<T | null>(null);
  useEffect(() => {
    O(false);
    S("");
    P(1);
    C(null);
  }, [endpoint]);
  useEffect(() => {
    if (!open) return;
    const abort = new AbortController();
    D(null);
    E("");
    const timer = setTimeout(() => {
      fetch(
        endpoint +
          (endpoint.includes("?") ? "&" : "?") +
          new URLSearchParams({ q: search, page: String(page) }),
        { signal: abort.signal, cache: "no-store" },
      )
        .then(async (r) => {
          if (!r.ok)
            throw Error((await r.json()).message || "دریافت فهرست ممکن نشد.");
          return r.json();
        })
        .then(D)
        .catch((e) => {
          if (!abort.signal.aborted) E(e.message);
        });
    }, 200);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [open, endpoint, search, page, retry]);
  function close() {
    O(false);
  }
  function choose(item: T) {
    C(item);
    onChange(item);
    close();
    trigger.current?.focus({ preventScroll: true });
  }
  return (
    <div className="record-picker" data-ui="record-picker">
      <label
        id={id + "-label"}
        className={hideLabel ? "ui-visually-hidden" : undefined}
      >
        {label}
      </label>
      <button
        ref={trigger}
        type="button"
        className="record-picker-trigger"
        aria-labelledby={id + "-label " + id + "-value"}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        disabled={disabled}
        onClick={() => {
          if (!open) {
            D(null);
            E("");
          }
          O(!open);
          S("");
          P(1);
        }}
      >
        <span id={id + "-value"} data-placeholder={!value}>
          {selectedTitle ||
            (chosen?.id === value ? chosen.title : undefined) ||
            (value ? "انتخاب‌شده" : "انتخاب کنید")}
        </span>
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
          aria-hidden
        >
          <path d="m7 10 5 5 5-5" />
        </svg>
      </button>
      <AnchoredPopover
        open={open}
        anchor={trigger}
        onClose={close}
        label={"انتخاب " + label}
        className="record-picker-panel"
        matchWidth
      >
        <div className="record-picker-search">
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            aria-hidden
          >
            <circle cx="10.5" cy="10.5" r="6.5" />
            <path d="m16 16 4 4" />
          </svg>
          <input
            aria-label={"جست‌وجوی " + label}
            placeholder="نام یا کد را جست‌وجو کنید…"
            value={search}
            onChange={(e) => {
              S(e.target.value);
              P(1);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                e.currentTarget
                  .closest(".ui-popover")
                  ?.querySelector<HTMLButtonElement>(
                    ".record-picker-options button:not(:disabled)",
                  )
                  ?.focus();
              }
            }}
          />
          {search && (
            <button
              type="button"
              aria-label="پاک‌کردن جست‌وجو"
              onClick={() => {
                S("");
                P(1);
              }}
            >
              ×
            </button>
          )}
        </div>
        <div
          className="record-picker-options"
          id={id}
          aria-busy={!data && !error}
          onKeyDown={(e) => {
            if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key))
              return;
            e.preventDefault();
            const buttons = Array.from(
              e.currentTarget.querySelectorAll<HTMLButtonElement>(
                "button:not(:disabled)",
              ),
            );
            const index = buttons.indexOf(
              document.activeElement as HTMLButtonElement,
            );
            const next =
              e.key === "Home"
                ? 0
                : e.key === "End"
                  ? buttons.length - 1
                  : (index +
                      (e.key === "ArrowDown" ? 1 : -1) +
                      buttons.length) %
                    buttons.length;
            buttons[next]?.focus();
          }}
        >
          {error ? (
            <div className="record-picker-state" role="alert">
              <strong>دریافت فهرست ممکن نشد</strong>
              <p>{error}</p>
              <button type="button" onClick={() => R((x) => x + 1)}>
                تلاش دوباره
              </button>
            </div>
          ) : !data ? (
            <p className="record-picker-state" role="status">
              در حال دریافت گزینه‌ها…
            </p>
          ) : !data.items.length ? (
            <div className="record-picker-state">
              <svg
                width="28"
                height="28"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                aria-hidden
              >
                <circle cx="10.5" cy="10.5" r="6.5" />
                <path d="m16 16 4 4" />
              </svg>
              <strong>
                {search ? "نتیجه‌ای پیدا نشد" : "هنوز گزینه‌ای ثبت نشده است"}
              </strong>
              <p>
                {search
                  ? "عبارت دیگری را جست‌وجو کنید."
                  : "ابتدا اطلاعات مرتبط را در بخش مدیریت تعریف کنید."}
              </p>
            </div>
          ) : (
            data.items.map((item) => (
              <button
                type="button"
                key={item.id}
                disabled={!item.active && !allowInactive}
                aria-pressed={value === item.id}
                onClick={() => choose(item)}
              >
                <span>
                  <strong>{item.title}</strong>
                  {(item.detail || item.code) && (
                    <small>{item.detail || item.code}</small>
                  )}
                </span>
                <span className="record-picker-option-mark" aria-hidden>
                  {item.id === value ? "✓" : !item.active ? "غیرفعال" : ""}
                </span>
              </button>
            ))
          )}
        </div>
        {data && (
          <div className="record-picker-footer">
            <span>{data.total.toLocaleString("fa")} گزینه</span>
            {data.total > data.pageSize && (
              <div className="record-picker-pagination">
                <button
                  type="button"
                  aria-label="صفحهٔ قبلی گزینه‌ها"
                  disabled={page === 1}
                  onClick={() => P(page - 1)}
                >
                  ‹
                </button>
                <span>
                  {page.toLocaleString("fa")} /{" "}
                  {Math.ceil(data.total / data.pageSize).toLocaleString("fa")}
                </span>
                <button
                  type="button"
                  aria-label="صفحهٔ بعدی گزینه‌ها"
                  disabled={page * data.pageSize >= data.total}
                  onClick={() => P(page + 1)}
                >
                  ›
                </button>
              </div>
            )}
          </div>
        )}
      </AnchoredPopover>
    </div>
  );
}
