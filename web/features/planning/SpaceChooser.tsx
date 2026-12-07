"use client";
import { useEffect, useState } from "react";
import type { Page, SpaceCheck, SpaceNeed } from "./types";
export function SpaceChooser({
  center,
  need,
  selected,
  onChange,
}: {
  center: string;
  need: SpaceNeed;
  selected: string;
  onChange: (v: SpaceCheck) => void;
}) {
  const [search, setSearch] = useState(""),
    [page, setPage] = useState(1),
    [data, setData] = useState<Page<SpaceCheck> | null>(null),
    [error, setError] = useState(""),
    [generation, setGeneration] = useState(0);
  const fingerprint = JSON.stringify(need),
    valid =
      !!need.kindId &&
      need.capacity > 0 &&
      need.equipment.every(
        (x) => Number.isInteger(x.quantity) && x.quantity > 0,
      );
  useEffect(() => {
    setPage(1);
  }, [fingerprint]);
  useEffect(() => {
    setData(null);
    setError("");
    if (!valid) return;
    const abort = new AbortController(),
      timer = setTimeout(() => {
        fetch(
          "/api/centers/" +
            encodeURIComponent(center) +
            "/education/space-check?" +
            new URLSearchParams({ q: search, page: String(page) }),
          {
            method: "POST",
            signal: abort.signal,
            headers: { "Content-Type": "application/json" },
            body: fingerprint,
          },
        )
          .then(async (r) => {
            if (!r.ok) throw Error((await r.json()).message);
            return r.json();
          })
          .then(setData)
          .catch((e) => {
            if (!abort.signal.aborted) setError(e.message);
          });
      }, 200);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [center, fingerprint, valid, search, page, generation]);
  return (
    <section className="planning-space-chooser">
      <div className="planning-section-heading">
        <h3>انتخاب فضای پیشنهادی</h3>
        <button
          type="button"
          className="planning-secondary"
          disabled={!valid}
          onClick={() => setGeneration((n) => n + 1)}
        >
          بررسی دوباره
        </button>
      </div>
      <p className="planning-help">
        ظرفیت، نوع فضا و تجهیزات هر گزینه با نیاز همین ارائه مقایسه می‌شود.
        انتخاب فضا به معنی رزرو ساعت برگزاری نیست.
      </p>
      {!valid ? (
        <p className="planning-notice">
          ابتدا نوع فضا، ظرفیت و تعداد تجهیزات موردنیاز را تکمیل کنید.
        </p>
      ) : (
        <>
          <label>
            جست‌وجوی فضای پیشنهادی
            <input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="نام یا کد فضا"
            />
          </label>
          {error && <p role="alert">{error}</p>}
          {!data && !error && <p role="status">در حال بررسی فضاها…</p>}
          <div className="planning-space-options">
            {data?.items.map((space) => (
              <article
                key={space.spaceId}
                className={selected === space.spaceId ? "selected" : ""}
              >
                <div className="planning-section-heading">
                  <h4>{space.title}</h4>
                  <span
                    className={
                      "planning-status " + (!space.suitable ? "warning" : "")
                    }
                  >
                    {space.suitable ? "مناسب" : "دارای مانع"}
                  </span>
                </div>
                <p>{space.capacity.toLocaleString("fa")} نفر ظرفیت</p>
                {space.blockers.length > 0 && (
                  <ul>
                    {space.blockers.map((b, i) => (
                      <li key={i}>{b}</li>
                    ))}
                  </ul>
                )}
                <button
                  type="button"
                  className={
                    selected === space.spaceId
                      ? "planning-selected-button"
                      : "planning-secondary"
                  }
                  disabled={!space.suitable}
                  onClick={() => onChange(space)}
                >
                  {selected === space.spaceId
                    ? "✓ انتخاب شده"
                    : "انتخاب این فضا"}
                </button>
              </article>
            ))}
          </div>
          {data?.total === 0 && (
            <p className="planning-notice">
              فضایی پیدا نشد. از بخش فضا و تجهیزات، فضای موردنیاز را تعریف کنید.
            </p>
          )}
          {data && data.total > data.pageSize && (
            <div className="planning-pagination">
              <button
                type="button"
                disabled={page === 1}
                onClick={() => setPage(page - 1)}
              >
                قبلی
              </button>
              <span>صفحهٔ {page.toLocaleString("fa")}</span>
              <button
                type="button"
                disabled={page * data.pageSize >= data.total}
                onClick={() => setPage(page + 1)}
              >
                بعدی
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
