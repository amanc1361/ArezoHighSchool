"use client";
import { useEffect, useState } from "react";
import type { components } from "../identity/schema";
import "./audience.css";
type M = components["schemas"];
const reasons: Record<string, string> = {
  user: "انتخاب مستقیم",
  group: "عضویت گروه",
  class: "عضویت کلاس",
  offering: "انتخاب واحد",
};

export function AudienceRoster({
  center,
  content,
  onCount,
  examId,
}: {
  center: string;
  examId?: string;
  content: M["ExamContent"];
  onCount?: (count: number | null) => void;
}) {
  const root = "/api/centers/" + encodeURIComponent(center) + "/exams",
    [preview, V] = useState<M["ExamAudiencePreviewPage"] | null>(null),
    [error, E] = useState(""),
    [page, P] = useState(1),
    [query, Q] = useState(""),
    [retry, R] = useState(0);
  const key = JSON.stringify({
    yearId: content.yearId || "",
    classes: content.classes || [],
    offerings: content.offerings || [],
    users: content.users,
    groups: content.groups,
    opensLocal: content.opensLocal,
  });
  useEffect(() => {
    P(1);
    Q("");
  }, [key]);
  useEffect(() => {
    const abort = new AbortController();
    V(null);
    if (!query) onCount?.(null);
    E("");
    if (!content.opensLocal) return;
    const timer = setTimeout(() => {
      fetch(
        root +
          (examId
            ? "/" + encodeURIComponent(examId) + "/audience?"
            : "/audience-preview?") +
          new URLSearchParams({ page: String(page), q: query }),
        {
          method: examId ? "GET" : "POST",
          headers: { "Content-Type": "application/json" },
          body: examId ? undefined : key,
          signal: abort.signal,
          cache: "no-store",
        },
      )
        .then(async (r) => {
          if (!r.ok) throw Error((await r.json()).message);
          return r.json() as Promise<M["ExamAudiencePreviewPage"]>;
        })
        .then((data) => {
          V(data);
          if (!query) onCount?.(data.total);
        })
        .catch((e) => {
          if (!abort.signal.aborted) E(e.message);
        });
    }, 300);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [key, page, query, retry, root, content.opensLocal, onCount, examId]);

  return (
    <div className="audience-review">
      <div className="audience-review-heading">
        <div>
          <h3>بازبینی فهرست نهایی</h3>
          <p>
            عضویت آموزشی در تاریخ آغاز آزمون ملاک است. تغییر ثبت‌نام یا
            غیرفعال‌شدن حساب در مراجعهٔ بعدی بررسی می‌شود.
          </p>
        </div>
      </div>
      {!content.opensLocal ? (
        <p className="audience-empty">
          برای محاسبهٔ مخاطبان، تاریخ و ساعت آغاز آزمون را وارد کنید.
        </p>
      ) : (
        <>
          <label>
            جست‌وجوی مخاطب نهایی
            <input
              value={query}
              onChange={(e) => {
                Q(e.target.value);
                P(1);
              }}
              placeholder="نام یا نام کاربری"
            />
          </label>
          {error ? (
            <div role="alert" className="audience-error">
              <p>{error}</p>
              <p>سال، تاریخ آغاز آزمون و انتخاب‌های غیرفعال را بررسی کنید.</p>
              <button
                className="exam-secondary"
                type="button"
                onClick={() => R((x) => x + 1)}
              >
                بررسی دوباره
              </button>
            </div>
          ) : !preview ? (
            <p role="status">در حال محاسبهٔ مخاطبان…</p>
          ) : (
            <>
              <p className="audience-count" role="status">
                {preview.total.toLocaleString("fa")} هنرجوی مجاز
                {query ? " در نتیجهٔ جست‌وجو" : " بدون تکرار"}
              </p>
              {!preview.items.length ? (
                <div className="audience-empty">
                  <strong>هنرجویی با این شرایط پیدا نشد</strong>
                  <p>
                    منابع انتخاب، تاریخ عضویت و فعال بودن حساب را بررسی کنید.
                  </p>
                </div>
              ) : (
                <ul className="audience-people">
                  {preview.items.map((person) => (
                    <li key={person.username}>
                      <div>
                        <strong>{person.name}</strong>
                        <bdi>{person.username}</bdi>
                      </div>
                      <div>
                        {person.sources.map((reason) => (
                          <span key={reason}>{reasons[reason] || reason}</span>
                        ))}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              {preview.total > 20 && (
                <nav
                  className="audience-pagination"
                  aria-label="صفحه‌بندی مخاطبان نهایی"
                >
                  <button
                    className="exam-secondary"
                    type="button"
                    disabled={page === 1}
                    onClick={() => P(page - 1)}
                  >
                    قبلی
                  </button>
                  <span>صفحهٔ {page.toLocaleString("fa")}</span>
                  <button
                    className="exam-secondary"
                    type="button"
                    disabled={page * 20 >= preview.total}
                    onClick={() => P(page + 1)}
                  >
                    بعدی
                  </button>
                </nav>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
