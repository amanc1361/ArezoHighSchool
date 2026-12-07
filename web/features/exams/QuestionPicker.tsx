"use client";
import { useEffect, useState } from "react";
import type { components } from "../identity/schema";
type M = components["schemas"];
export function QuestionPicker({
  center,
  selected,
  change,
  disabled,
}: {
  center: string;
  selected: M["ExamSelection"][];
  change: (selected: M["ExamSelection"][]) => void;
  disabled: boolean;
}) {
  const [search, S] = useState(""),
    [page, P] = useState(1),
    [results, R] = useState<M["QuestionPage"] | null>(null),
    [error, E] = useState(""),
    [loading, L] = useState(false);
  useEffect(() => {
    const abort = new AbortController();
    L(true);
    E("");
    fetch(
      "/api/centers/" +
        encodeURIComponent(center) +
        "/questions?" +
        new URLSearchParams({ q: search, page: String(page) }),
      { signal: abort.signal, cache: "no-store" },
    )
      .then(async (r) => {
        if (!r.ok) throw Error((await r.json()).message);
        R(await r.json());
      })
      .catch((e) => {
        if (!abort.signal.aborted) E(e.message);
      })
      .finally(() => {
        if (!abort.signal.aborted) L(false);
      });
    return () => abort.abort();
  }, [center, search, page]);
  return (
    <section className="exam-section">
      <div className="exam-section-heading">
        <h2>انتخاب سؤال از بانک</h2>
        <span>{selected.length.toLocaleString("fa")} انتخاب‌شده</span>
      </div>
      <label>
        جست‌وجوی سؤال
        <input
          value={search}
          onChange={(e) => {
            S(e.target.value);
            P(1);
          }}
          placeholder="صورت سؤال یا درس"
        />
      </label>
      {loading && <p role="status">در حال دریافت سؤال‌ها…</p>}
      {error && <p role="alert">{error}</p>}
      <div className="exam-bank">
        {results?.items.map((q) => {
          const current = selected.find((item) => item.id === q.id);
          return (
            <label
              className={"exam-bank-item " + (current ? "selected" : "")}
              key={q.id}
            >
              <input
                disabled={disabled || (q.needsMapping && !current)}
                type="checkbox"
                checked={!!current}
                onChange={() =>
                  change(
                    current
                      ? selected.filter((item) => item.id !== q.id)
                      : [...selected, { id: q.id, version: q.version }],
                  )
                }
              />
              <span>
                <strong>{q.prompt}</strong>
                <small>
                  {q.subject} · {q.author} · نسخهٔ{" "}
                  {(current?.version ?? q.version).toLocaleString("fa")}
                  {q.hasImage ? " · تصویری" : ""}
                  {q.needsMapping ? " · نیازمند تطبیق درس و مبحث" : ""}
                </small>
              </span>
            </label>
          );
        })}
      </div>
      {results && !results.items.length && (
        <p>سؤالی پیدا نشد. ابتدا سؤال را در بانک تألیف کنید.</p>
      )}
      <nav aria-label="صفحه‌بندی بانک سؤال" className="exam-picker-pages">
        <button
          type="button"
          className="exam-secondary"
          disabled={page <= 1 || loading}
          onClick={() => P(page - 1)}
        >
          قبلی
        </button>
        <span>صفحهٔ {page.toLocaleString("fa")}</span>
        <button
          type="button"
          className="exam-secondary"
          disabled={
            !results || page * results.pageSize >= results.total || loading
          }
          onClick={() => P(page + 1)}
        >
          بعدی
        </button>
      </nav>
    </section>
  );
}
