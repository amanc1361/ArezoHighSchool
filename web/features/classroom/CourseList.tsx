"use client";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Pagination } from "../attendance/Pagination";
import { root, base, read, type Course, type Page } from "./types";
export function CourseList({ center }: { center: string }) {
  const [data, D] = useState<Page<Course> | null>(null),
    [q, Q] = useState(""),
    [applied, A] = useState(""),
    [busy, B] = useState(false),
    [error, E] = useState("");
  const generation = useRef(0);
  const api = root(center);
  async function load(query: string, p = 1) {
    const n = ++generation.current;
    B(true);
    E("");
    try {
      const d = await read<Page<Course>>(
        api + "?" + new URLSearchParams({ q: query, page: String(p) }),
      );
      if (n === generation.current) {
        D(d);
        A(query);
      }
    } catch (e) {
      if (n === generation.current)
        E(e instanceof Error ? e.message : "خطا در دریافت درس‌ها");
    } finally {
      if (n === generation.current) B(false);
    }
  }
  useEffect(() => {
    void load("");
    return () => {
      generation.current++;
    };
  }, [api]);
  return (
    <div className="learning-page">
      <form
        className="learning-search"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          void load(q);
        }}
      >
        <label>
          جست‌وجوی درس، کلاس یا سال
          <input
            value={q}
            maxLength={100}
            onChange={(e) => Q(e.target.value)}
            placeholder="نام درس یا کلاس"
          />
        </label>
        <button disabled={busy}>جست‌وجو</button>
      </form>
      {error && (
        <p role="alert" className="learning-error">
          {error}
        </p>
      )}
      {busy && <p role="status">در حال دریافت درس‌ها…</p>}
      {data && (
        <>
          <p>
            {data.total.toLocaleString("fa")} ارائهٔ درس در محدودهٔ دسترسی شما
          </p>
          <div className="learning-course-list">
            {data.items.map((c) => (
              <article key={c.id}>
                <span className="learning-eyebrow">{c.yearTitle}</span>
                <h2>{c.title}</h2>
                <p>{c.classTitle}</p>
                <div className="learning-card-footer">
                  <span className="learning-badge">
                    {c.modules.length ? "پودمانی" : "سالی‌واحدی"}
                  </span>
                  <Link
                    className="learning-link"
                    href={base(center) + "/" + c.id}
                  >
                    ورود به میزکار درس ←
                  </Link>
                </div>
              </article>
            ))}
          </div>
          {!data.items.length && (
            <section className="learning-empty">
              <h2>درسی برای نمایش وجود ندارد</h2>
              <p>
                برای دبیر، تخصیص ارائهٔ درس و برای هنرجو، انتخاب واحد باید ثبت
                شده باشد.
              </p>
            </section>
          )}
          <Pagination
            page={data.page}
            total={data.total}
            size={data.pageSize}
            disabled={busy}
            label="صفحه‌بندی درس‌ها"
            onChange={(p) => void load(applied, p)}
          />
        </>
      )}
    </div>
  );
}
