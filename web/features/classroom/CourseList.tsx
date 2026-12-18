"use client";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Pagination } from "../attendance/Pagination";
import { CourseCard } from "./CourseCard";
import { NavIcon } from "../workspace/NavIcon";
import { root, read, type Course, type Page } from "./types";
import "./course-directory.css";
export function CourseList({ center }: { center: string }) {
  const [data, D] = useState<Page<Course> | null>(null),
    [q, Q] = useState(""),
    [applied, A] = useState(""),
    [busy, B] = useState(true),
    [error, E] = useState("");
  const searchId = useId();
  const generation = useRef(0),
    pending = useRef<AbortController | null>(null),
    lastRequest = useRef({ query: "", page: 1 }),
    focusResults = useRef(false),
    heading = useRef<HTMLHeadingElement>(null);
  const api = root(center);
  async function load(query: string, page = 1, focus = false) {
    const n = ++generation.current;
    pending.current?.abort();
    const abort = new AbortController();
    pending.current = abort;
    lastRequest.current = { query, page };
    focusResults.current = focus;
    B(true);
    A(query);
    E("");
    D(null);
    try {
      const d = await read<Page<Course>>(
        api + "?" + new URLSearchParams({ q: query, page: String(page) }),
        abort.signal,
      );
      if (n === generation.current) {
        D(d);
        A(query);
        const url = new URL(window.location.href);
        if (query) url.searchParams.set("q", query); else url.searchParams.delete("q");
        if (page > 1) url.searchParams.set("page", String(page)); else url.searchParams.delete("page");
        window.history.replaceState(null, "", url);
      }
    } catch (e) {
      if (!abort.signal.aborted && n === generation.current)
        E(e instanceof Error ? e.message : "خطا در دریافت درس‌ها");
    } finally {
      if (n === generation.current) B(false);
    }
  }
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const query = params.get("q") || "";
    const page = Math.max(1, Number(params.get("page")) || 1);
    Q(query); A(query);
    void load(query, page);
    return () => {
      generation.current++;
      pending.current?.abort();
    };
  }, [api]);
  useEffect(() => {
    if (data && focusResults.current) {
      focusResults.current = false;
      heading.current?.focus({ preventScroll: true });
      heading.current?.scrollIntoView({ block: "nearest" });
    }
  }, [data]);
  function clear() {
    Q("");
    void load("", 1, true);
  }
  return (
    <div className="learning-page course-directory">
      <form
        className="course-directory-search"
        role="search"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          void load(q.trim(), 1, true);
        }}
      >
        <div className="course-directory-search-heading">
          <span className="course-directory-search-icon" aria-hidden>
            <NavIcon name="education" />
          </span>
          <div>
            <h2>درس موردنظرتان را پیدا کنید</h2>
            <p>با نام درس، کلاس یا سال تحصیلی جست‌وجو کنید.</p>
          </div>
        </div>
        <div className="course-directory-search-fields">
          <label htmlFor={searchId}>جست‌وجوی درس، کلاس یا سال</label>
          <div className="course-directory-search-row">
            <input
              id={searchId}
              type="search"
              value={q}
              maxLength={100}
              onChange={(e) => Q(e.target.value)}
              placeholder="مثلاً طراحی، دهم یا سال تحصیلی"
            />
            <button className="learning-primary" type="submit" disabled={busy}>
              جست‌وجو
            </button>
            {(q || applied) && (
              <button
                type="button"
                className="course-directory-clear"
                onClick={clear}
              >
                پاک کردن
              </button>
            )}
          </div>
        </div>
      </form>
      <div className="course-directory-results-heading">
        <div>
          <h2 ref={heading} tabIndex={-1}>
            درس‌های من
          </h2>
          <p>
            {applied ? (
              <>نتایج جست‌وجو برای «{applied}»</>
            ) : (
              "برای مشاهدهٔ جلسات، فعالیت‌ها و نتایج، وارد میزکار درس شوید."
            )}
          </p>
        </div>
        {data && (
          <span className="course-directory-count">
            <strong>{data.total.toLocaleString("fa")}</strong> ارائهٔ درس
          </span>
        )}
      </div>
      {error && (
        <div role="alert" className="learning-error course-directory-error">
          <p>{error}</p>
          <button
            type="button"
            onClick={() =>
              void load(
                lastRequest.current.query,
                lastRequest.current.page,
                true,
              )
            }
          >
            دریافت دوباره
          </button>
        </div>
      )}
      {busy && (
        <div className="course-directory-loading" role="status">
          <span aria-hidden>
            <NavIcon name="education" />
          </span>
          <strong>در حال دریافت درس‌ها…</strong>
          <p>فهرست درس‌های مجاز شما آماده می‌شود.</p>
        </div>
      )}
      {data && (
        <>
          {data.items.length > 0 ? (
            <div className="course-directory-grid">
              {data.items.map((course) => (
                <CourseCard key={course.id} center={center} course={course} />
              ))}
            </div>
          ) : (
            <section className="learning-empty course-directory-empty">
              <span className="course-card-icon" aria-hidden>
                <NavIcon name="education" />
              </span>
              <h2>
                {data.total > 0
                  ? "این صفحه دیگر رکوردی ندارد"
                  : applied
                    ? "درسی با این جست‌وجو پیدا نشد"
                    : "هنوز درسی برای نمایش وجود ندارد"}
              </h2>
              <p>
                {applied
                  ? "نام کوتاه‌تر یا نام کلاس و سال تحصیلی را جست‌وجو کنید."
                  : "درس‌های تخصیص‌یافتهٔ دبیر و انتخاب واحد هنرجو در این بخش نمایش داده می‌شوند."}
              </p>
              {(applied || data.total > 0) && (
                <button
                  type="button"
                  onClick={() =>
                    data.total > 0 ? void load(applied, 1, true) : clear()
                  }
                >
                  {data.total > 0 ? "بازگشت به صفحهٔ اول" : "نمایش همهٔ درس‌ها"}
                </button>
              )}
            </section>
          )}
          <div className="course-directory-pagination">
            {data.items.length > 0 && (
              <small>
                نمایش{" "}
                {((data.page - 1) * data.pageSize + 1).toLocaleString("fa")} تا{" "}
                {Math.min(
                  (data.page - 1) * data.pageSize + data.items.length,
                  data.total,
                ).toLocaleString("fa")}{" "}
                از {data.total.toLocaleString("fa")} ارائه
              </small>
            )}
            <Pagination
              page={data.page}
              total={data.total}
              size={data.pageSize}
              disabled={busy}
              label="صفحه‌بندی درس‌ها"
              onChange={(page) => void load(applied, page, true)}
            />
          </div>
        </>
      )}
    </div>
  );
}
