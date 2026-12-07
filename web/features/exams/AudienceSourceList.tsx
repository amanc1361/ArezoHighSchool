"use client";
import { useEffect, useState } from "react";
import type { components } from "../identity/schema";
type Choice = components["schemas"]["ExamAudienceChoice"];
type Page = components["schemas"]["ExamAudienceSourcePage"];
export function AudienceSourceList({
  endpoint,
  label,
  selected,
  change,
  disabled,
}: {
  endpoint: string;
  label: string;
  selected: string[];
  change: (ids: string[]) => void;
  disabled: boolean;
}) {
  const [search, S] = useState(""),
    [page, P] = useState(1),
    [data, D] = useState<Page | null>(null),
    [error, E] = useState(""),
    [retry, R] = useState(0),
    [names, N] = useState<Record<string, Choice>>({});
  useEffect(() => {
    S("");
    P(1);
  }, [endpoint]);
  useEffect(() => {
    const abort = new AbortController();
    D(null);
    E("");
    const timer = setTimeout(() => {
      fetch(
        endpoint + "&" + new URLSearchParams({ q: search, page: String(page) }),
        { signal: abort.signal, cache: "no-store" },
      )
        .then(async (r) => {
          if (!r.ok) throw Error((await r.json()).message);
          return r.json() as Promise<Page>;
        })
        .then((next) => {
          D(next);
          N((old) => ({
            ...old,
            ...Object.fromEntries(next.items.map((i) => [i.id, i])),
          }));
        })
        .catch((e) => {
          if (!abort.signal.aborted) E(e.message);
        });
    }, 200);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [endpoint, search, page, retry]);
  const selectedKey = selected.join(",");
  useEffect(() => {
    if (!selectedKey) return;
    const abort = new AbortController();
    (async () => {
      let nextPage = 1,
        total = 1;
      while ((nextPage - 1) * 20 < total) {
        const r = await fetch(
          endpoint +
            "&" +
            new URLSearchParams({
              selected: selectedKey,
              page: String(nextPage),
            }),
          { signal: abort.signal, cache: "no-store" },
        );
        if (!r.ok) return;
        const result: Page = await r.json();
        total = result.total;
        N((old) => ({
          ...old,
          ...Object.fromEntries(result.items.map((i) => [i.id, i])),
        }));
        nextPage++;
      }
    })().catch(() => {});
    return () => abort.abort();
  }, [endpoint, selectedKey]);
  return (
    <div className="audience-source-list">
      <label>
        جست‌وجوی {label}
        <input
          value={search}
          disabled={disabled}
          placeholder="نام یا کد را وارد کنید"
          onChange={(e) => {
            S(e.target.value);
            P(1);
          }}
        />
      </label>
      <div className="audience-source-results" aria-busy={!data && !error}>
        {error ? (
          <div role="alert">
            <p>{error}</p>
            <button
              type="button"
              className="exam-secondary"
              onClick={() => R((x) => x + 1)}
            >
              تلاش دوباره
            </button>
          </div>
        ) : !data ? (
          <p role="status">در حال دریافت فهرست…</p>
        ) : !data.items.length ? (
          <div className="audience-empty">
            <strong>
              {search
                ? "نتیجه‌ای برای این جست‌وجو پیدا نشد"
                : "هنوز موردی برای انتخاب وجود ندارد"}
            </strong>
            <p>
              {search
                ? "نام یا کد دیگری را امتحان کنید."
                : "ابتدا تعاریف و عضویت‌های مربوط را در بخش مدیریت ثبت کنید."}
            </p>
          </div>
        ) : (
          data.items.map((item) => (
            <label className="audience-choice" key={item.id}>
              <input
                type="checkbox"
                disabled={disabled}
                checked={selected.includes(item.id)}
                onChange={() =>
                  change(
                    selected.includes(item.id)
                      ? selected.filter((id) => id !== item.id)
                      : [...selected, item.id],
                  )
                }
              />
              <span>
                <strong>{item.title}</strong>
                <small>{item.detail}</small>
              </span>
            </label>
          ))
        )}
      </div>
      {data && data.total > 20 && (
        <nav className="audience-pagination" aria-label={"صفحه‌بندی " + label}>
          <button
            type="button"
            className="exam-secondary"
            disabled={page === 1 || disabled}
            onClick={() => P(page - 1)}
          >
            قبلی
          </button>
          <span>
            صفحهٔ {page.toLocaleString("fa")} از{" "}
            {Math.ceil(data.total / 20).toLocaleString("fa")}
          </span>
          <button
            type="button"
            className="exam-secondary"
            disabled={page * 20 >= data.total || disabled}
            onClick={() => P(page + 1)}
          >
            بعدی
          </button>
        </nav>
      )}
      {!!selected.length && (
        <details className="audience-selected" open>
          <summary>
            {selected.length.toLocaleString("fa")} انتخاب‌شده · مشاهده و حذف
          </summary>
          <div>
            {selected.map((id) => (
              <button
                type="button"
                className="audience-chip"
                key={id}
                disabled={disabled}
                onClick={() => change(selected.filter((i) => i !== id))}
                aria-label={"حذف " + (names[id]?.title || id) + " از مخاطبان"}
              >
                {names[id]?.title || id}
                {names[id] && !names[id].active && (
                  <small> · غیرفعال یا حذف‌شده</small>
                )}{" "}
                <span aria-hidden>×</span>
              </button>
            ))}
          </div>
        </details>
      )}
    </div>
  );
}
