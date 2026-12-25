"use client";
import { useEffect, useState } from "react";
import type { components } from "../identity/schema";
import { AsyncRecordPicker } from "../../components/forms/AsyncRecordPicker";
import { AudienceSourceList } from "./AudienceSourceList";
import "./audience.css";
import { AudienceRoster } from "./AudienceRoster";
type M = components["schemas"];
type Kind = "classes" | "offerings" | "users" | "groups";
const labels: Record<Kind, string> = {
  classes: "کلاس‌ها",
  offerings: "ارائه‌های درس",
  users: "هنرجویان مشخص",
  groups: "گروه‌های داوطلبان",
};
export function AudiencePicker({
  center,
  content,
  change,
  disabled,
}: {
  center: string;
  content: M["ExamContent"];
  change: (patch: Partial<M["ExamContent"]>) => void;
  disabled: boolean;
}) {
  const root = "/api/centers/" + encodeURIComponent(center) + "/exams",
    [tab, T] = useState<Kind>("classes"),
    [yearTitle, Y] = useState(""),
    [pending, Pending] = useState<M["ExamAudienceChoice"] | null>(null),
    [count, Count] = useState<number | null>(null);
  const year = content.yearId || "",
    classes = content.classes || [],
    offerings = content.offerings || [];
  const source = {
    yearId: year,
    classes,
    offerings,
    users: content.users,
    groups: content.groups,
    opensLocal: content.opensLocal,
  };

  const hasAudience = classes.length + offerings.length + content.users.length + content.groups.length > 0;

  useEffect(() => {
    if (!year) {
      Y("");
      return;
    }
    const abort = new AbortController();
    fetch(
      root +
        "/audience-sources?kind=years&selected=" +
        encodeURIComponent(year),
      { signal: abort.signal, cache: "no-store" },
    )
      .then((r) => r.json())
      .then((data: M["ExamAudienceSourcePage"]) =>
        Y(data.items?.[0]?.title || "سال قبلی در دسترس نیست"),
      )
      .catch(() => {});
    return () => abort.abort();
  }, [root, year]);
  function setYear(item: M["ExamAudienceChoice"]) {
    Y(item.title);
    change({ yearId: item.id, classes: [], offerings: [] });
    Pending(null);
  }
  return (
    <section className="exam-section audience-panel">
      <div className="audience-heading">
        <h2>مخاطبان آزمون</h2>
        <span className="audience-total">
          {!hasAudience ? "۰" : !content.opensLocal || count === null ? "—" : count.toLocaleString("fa")}
          <small>هنرجوی مجاز</small>
        </span>
      </div>
      <div className="audience-year">
        <AsyncRecordPicker<M["ExamAudienceChoice"]>
          endpoint={root + "/audience-sources?kind=years"}
          label="سال تحصیلی مخاطبان"
          value={year}
          selectedTitle={yearTitle}
          disabled={disabled}
          onChange={(item) => {
            if (item.id === year) return;
            if (classes.length + offerings.length) Pending(item);
            else setYear(item);
          }}
        />
      </div>
      {pending && (
        <div className="audience-year-confirm" role="status">
          <p>
            با تغییر سال به «{pending.title}»، انتخاب کلاس‌ها و ارائه‌های قبلی
            پاک می‌شود. هنرجویان و گروه‌های مشخص حفظ می‌شوند.
          </p>
          <button
            type="button"
            onClick={() => setYear(pending)}
            disabled={disabled}
          >
            تغییر سال و پاک‌کردن انتخاب‌های آموزشی
          </button>
          <button
            type="button"
            className="exam-secondary"
            onClick={() => Pending(null)}
          >
            انصراف
          </button>
        </div>
      )}
      <div className="audience-tabs" role="group" aria-label="روش انتخاب مخاطب">
        {(Object.keys(labels) as Kind[]).map((kind) => (
          <button
            type="button"
            key={kind}
            aria-pressed={tab === kind}
            onClick={() => T(kind)}
            disabled={disabled}
          >
            {labels[kind]}
            <span>
              {(source[kind] as string[]).length.toLocaleString("fa")}
            </span>
          </button>
        ))}
      </div>
      {(tab === "classes" || tab === "offerings") && !year ? (
        <div className="audience-empty">
          <strong>ابتدا سال تحصیلی را انتخاب کنید</strong>
        </div>
      ) : (
        <AudienceSourceList
          key={tab + year}
          endpoint={
            root +
            "/audience-sources?" +
            new URLSearchParams({ kind: tab, year })
          }
          label={labels[tab]}
          selected={source[tab]}
          disabled={disabled}
          change={(ids) => change({ [tab]: ids })}
        />
      )}
      {hasAudience && <AudienceRoster center={center} content={content} onCount={Count} />}
    </section>
  );
}
