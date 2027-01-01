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
    [filter, F] = useState<"all" | "active" | "done">("all"),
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
    <div className="learning-page course-directory m2-courses">
      <form
        className="course-directory-search"
        role="search"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          void load(q.trim(), 1, true);
        }}
      >
        <div className="course-directory-search-fields">
          <label htmlFor={searchId}>{center === "academy" ? "جست‌وجوی دوره" : "جست‌وجوی درس، کلاس یا سال"}</label>
          <div className="course-directory-search-row">
            <input
              id={searchId}
              type="search"
              value={q}
              maxLength={100}
              onChange={(e) => Q(e.target.value)}
              placeholder={center === "academy" ? "جستجوی دوره، مثلاً طراحی لباس" : "جستجوی درس، کلاس یا سال"}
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
          <div className="course-filter-chips" role="group" aria-label="وضعیت دوره‌ها">
            <button type="button" aria-pressed={filter === "all"} onClick={() => F("all")}>همه · {data.total.toLocaleString("fa")}</button>
            <button type="button" aria-pressed={filter === "active"} onClick={() => F("active")}>فعال</button>
            <button type="button" aria-pressed={filter === "done"} onClick={() => F("done")}>تمام‌شده</button>
          </div>
          <div className="course-list-head">
            <h2 ref={heading} tabIndex={-1}>{applied ? `درس‌های مطابق «${applied}»` : "همهٔ درس‌ها"}</h2>
            <span>{data.total.toLocaleString("fa")} {center === "academy" ? "دوره" : "درس"}</span>
          </div>
          {data.items.filter((course) => filter === "all" || (filter === "active") === course.active).length ? <ul className="course-rows">{data.items.filter((course) => filter === "all" || (filter === "active") === course.active).map((course) => <CourseCard key={course.id} center={center} course={course} />)}</ul>
          : <div className="course-empty">
              <strong>{data.total > 0 ? "این صفحه دیگر رکوردی ندارد" : applied ? "درسی با این جست‌وجو پیدا نشد" : "هنوز درسی برای نمایش وجود ندارد"}</strong>
              <p>{center === "academy" ? applied ? "نام کوتاه‌تر دوره را جست‌وجو کنید." : "دوره‌های مربی و ثبت‌نام‌های کارآموز در این بخش نمایش داده می‌شوند." : applied ? "نام کوتاه‌تر یا نام کلاس و سال تحصیلی را جست‌وجو کنید." : "درس‌های تخصیص‌یافتهٔ دبیر و انتخاب واحد هنرجو در این بخش نمایش داده می‌شوند."}</p>
              {data.total > 0 && <button type="button" disabled={busy} onClick={() => void load(applied, 1, true)}>بازگشت به صفحهٔ اول</button>}
            </div>}
          <Pagination page={data.page} total={data.total} size={data.pageSize} disabled={busy} label="صفحه‌بندی درس‌ها" onChange={(page) => void load(applied, page, true)} />
        </>
      )}
    </div>
  );
}
