"use client";
import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { PersianDateField } from "../../components/forms/PersianDateField";
import type { components } from "../identity/schema";

type Data = components["schemas"]["Insights"];

export function InsightFilters({ data, path }: { data: Data; path: string }) {
  const [q, Q] = useState(data.query);
  const [busy, start] = useTransition();
  const router = useRouter();

  function field(
    key: "yearId" | "trackId" | "classId" | "student",
    label: string,
    options: Data["years"],
  ) {
    return (
      <div className="ins-field">
        <label htmlFor={"insight-" + key}>{label}</label>
        <select
          id={"insight-" + key}
          value={q[key]}
          onChange={(e) =>
            Q({
              ...q,
              [key]: e.target.value,
              ...(key === "yearId"
                ? { trackId: "", classId: "", student: "" }
                : key === "trackId"
                  ? { classId: "", student: "" }
                  : key === "classId"
                    ? { student: "" }
                    : {}),
            })
          }
        >
          <option value="">همه</option>
          {options.map((o) => (
            <option key={o.id} value={o.id}>
              {o.title}
            </option>
          ))}
          {q[key] && !options.some((o) => o.id === q[key]) && (
            <option value={q[key]}>انتخاب فعلی؛ بدون نتیجه</option>
          )}
        </select>
      </div>
    );
  }

  const active =
    (q.yearId ? 1 : 0) + (q.trackId ? 1 : 0) + (q.classId ? 1 : 0) + (q.student ? 1 : 0);

  return (
    <form
      className="insight-filters"
      onSubmit={(e) => {
        e.preventDefault();
        start(() => router.push(path + "?" + new URLSearchParams(q)));
      }}
    >
      <div className="ins-filter-grid">
        <PersianDateField
          label="از تاریخ"
          value={q.startsOn}
          onChange={(v) => Q({ ...q, startsOn: v })}
        />
        <PersianDateField
          label="تا تاریخ"
          value={q.endsOn}
          onChange={(v) => Q({ ...q, endsOn: v })}
        />
        {field("yearId", "سال تحصیلی", data.years)}
        {field("trackId", "رشته", data.trackOptions)}
        {field("classId", "کلاس", data.classOptions)}
        {field("student", "هنرجو", data.studentOptions)}
      </div>
      <div className="ins-filter-actions">
        <button type="submit" className="ins-btn-primary" disabled={busy}>
          {busy ? "در حال دریافت…" : "اعمال فیلترها"}
        </button>
        <Link prefetch={false} className="ins-btn-ghost" href={path + "?source=" + q.source}>
          پاک‌کردن فیلترها
        </Link>
        <p>
          {active > 0 ? `${active.toLocaleString("fa")} فیلتر محدودکننده فعال است · ` : ""}
          تاریخ‌ها شمسی‌اند؛ بازه حداکثر ۳۶۶ روز
        </p>
      </div>
    </form>
  );
}
