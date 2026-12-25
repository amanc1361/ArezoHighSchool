"use client";
import { Pagination } from "../../components/navigation/Pagination";

import { useEffect, useState } from "react";
import type { components } from "../identity/schema";
type M = components["schemas"];
export function QuestionPicker({
  center,
  canAuthor,
  selected,
  change,
  disabled,
}: {
  center: string;
  canAuthor: boolean;
  selected: M["ExamSelection"][];
  change: (selected: M["ExamSelection"][]) => void;
  disabled: boolean;
}) {
  const [search, S] = useState(""),
    [page, P] = useState(1),
    [results, R] = useState<M["QuestionPage"] | null>(null),
    [error, E] = useState(""),
    [loading, L] = useState(false);
  const [refresh, reload] = useState(0);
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
  }, [center, search, page, refresh]);
  return (
    <section className="exam-section">
      <div className="exam-section-heading">
        <h2>انتخاب سؤال از بانک</h2>
        <span>{selected.length.toLocaleString("fa")} انتخاب‌شده</span>
      </div>
      {canAuthor && <div className="exam-builder-actions">
        <a href={"/workspace/" + encodeURIComponent(center) + "/questions/new"} target="_blank" rel="noopener noreferrer">تألیف سؤال در زبانهٔ جدید</a>
        <button type="button" disabled={loading} onClick={() => reload((n) => n + 1)}>بازخوانی بانک سؤال</button>
      </div>}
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
      <div className="exam-builder-actions">
        <button
          type="button"
          disabled={disabled || loading || !results}
          onClick={() =>
            change([
              ...selected,
              ...(results?.items ?? [])
                .filter(
                  (q) =>
                    !q.needsMapping && !selected.some((s) => s.id === q.id),
                )
                .slice(0, 200 - selected.length)
                .map((q) => ({ id: q.id, version: q.version })),
            ])
          }
        >
          انتخاب سؤال‌های مجاز این صفحه
        </button>
        <button
          type="button"
          disabled={disabled || !results}
          onClick={() =>
            change(
              selected.filter(
                (q) => !results?.items.some((v) => v.id === q.id),
              ),
            )
          }
        >
          برداشتن انتخاب‌های این صفحه
        </button>
      </div>
      <div className="exam-bank">
        {results?.items.map((q) => {
          const current = selected.find((item) => item.id === q.id);
          return (
            <label
              className={"exam-bank-item " + (current ? "selected" : "")}
              key={q.id}
            >
              <input
                disabled={
                  disabled ||
                  (q.needsMapping && !current) ||
                  (!current && selected.length >= 200)
                }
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
      <Pagination
        page={page}
        total={results?.total || 0}
        size={results?.pageSize || 20}
        onChange={(page) => P(page)}
        disabled={loading}
        label="صفحه‌بندی بانک سؤال"
      />
    </section>
  );
}
