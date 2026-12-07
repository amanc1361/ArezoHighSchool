"use client";
import type { FormEvent } from "react";
import { AsyncRecordPicker } from "../../components/forms/AsyncRecordPicker";
import { PersianDateField } from "../../components/forms/PersianDateField";
import type { OverviewQuery, OverviewChoice } from "./types";
type Titles = { year: string; class: string; course: string };
export function OverviewFilters({
  draft,
  titles,
  onTitlesChange: T,
  modules,
  onModulesChange: Modules,
  learning,
  label,
  busy,
  focusOptions,
  orderOptions,
  options,
  onChange: change,
  onApply: apply,
}: {
  draft: OverviewQuery;
  titles: Titles;
  onTitlesChange: (value: Titles) => void;
  modules: string[];
  onModulesChange: (value: string[]) => void;
  learning: boolean;
  label: string;
  busy: boolean;
  focusOptions: string[][];
  orderOptions: string[][];
  options: (kind: string) => string;
  onChange: (value: Partial<OverviewQuery>) => void;
  onApply: (value: OverviewQuery) => void;
}) {
  return (
    <form
      className="report-filters"
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        apply({ ...draft, page: 1 });
      }}
    >
      <div className="report-filter-grid">
        <PersianDateField
          label="از تاریخ"
          value={draft.startsOn}
          onChange={(startsOn) => change({ startsOn })}
        />
        <PersianDateField
          label="تا تاریخ"
          value={draft.endsOn}
          onChange={(endsOn) => change({ endsOn })}
        />
        <div>
          <AsyncRecordPicker<OverviewChoice>
            endpoint={options("years")}
            label="سال تحصیلی"
            value={draft.yearId}
            selectedTitle={titles.year || "سال انتخاب‌شده"}
            onChange={(v) => {
              T({ year: v.title, class: "", course: "" });
              Modules([]);
              change({
                yearId: v.id,
                classId: "",
                offeringId: "",
                module: 0,
              });
            }}
          />
          {draft.yearId && (
            <button
              type="button"
              className="report-clear"
              onClick={() => {
                T({ year: "", class: "", course: "" });
                Modules([]);
                change({
                  yearId: "",
                  classId: "",
                  offeringId: "",
                  module: 0,
                });
              }}
            >
              همهٔ سال‌ها
            </button>
          )}
        </div>
        <div>
          <AsyncRecordPicker<OverviewChoice>
            endpoint={options("classes")}
            label="کلاس"
            value={draft.classId}
            selectedTitle={titles.class || "کلاس انتخاب‌شده"}
            onChange={(v) => {
              T({ ...titles, class: v.title, course: "" });
              Modules([]);
              change({ classId: v.id, offeringId: "", module: 0 });
            }}
          />
          {draft.classId && (
            <button
              type="button"
              className="report-clear"
              onClick={() => {
                T({ ...titles, class: "", course: "" });
                Modules([]);
                change({ classId: "", offeringId: "", module: 0 });
              }}
            >
              همهٔ کلاس‌ها
            </button>
          )}
        </div>
        <div>
          <AsyncRecordPicker<OverviewChoice>
            endpoint={options("courses")}
            label="ارائهٔ درس"
            value={draft.offeringId}
            selectedTitle={titles.course || "درس انتخاب‌شده"}
            onChange={(v) => {
              T({ ...titles, course: v.title });
              Modules(v.modules);
              change({ offeringId: v.id, module: 0 });
            }}
          />
          {draft.offeringId && (
            <button
              type="button"
              className="report-clear"
              onClick={() => {
                T({ ...titles, course: "" });
                Modules([]);
                change({ offeringId: "", module: 0 });
              }}
            >
              همهٔ درس‌ها
            </button>
          )}
        </div>
        {learning &&
          draft.offeringId &&
          (modules.length > 0 || draft.module > 0) && (
            <label>
              پودمان
              <select
                aria-label="پودمان نمای فعالیت‌ها"
                value={draft.module}
                onChange={(e) => change({ module: Number(e.target.value) })}
              >
                <option value={0}>همهٔ پودمان‌ها</option>
                {modules.map((title, i) => (
                  <option key={i} value={i + 1}>
                    {title}
                  </option>
                ))}
                {draft.module > modules.length && (
                  <option value={draft.module}>پودمان انتخاب‌شده</option>
                )}
              </select>
            </label>
          )}
        <label>
          جست‌وجوی هنرجو
          <input
            aria-label={"جست‌وجوی هنرجو در نمای " + label}
            value={draft.q}
            maxLength={100}
            placeholder="نام یا نام کاربری"
            onChange={(e) => change({ q: e.target.value })}
          />
        </label>
        <label>
          پیگیری
          <select
            aria-label={"پیگیری " + label}
            value={draft.focus}
            onChange={(e) => change({ focus: e.target.value })}
          >
            <option value="">همهٔ هنرجویان</option>
            {focusOptions.map(([value, title]) => (
              <option key={value} value={value}>
                {title}
              </option>
            ))}
          </select>
        </label>
        <label>
          مرتب‌سازی
          <select
            aria-label={"مرتب‌سازی نمای " + label}
            value={draft.order}
            onChange={(e) => change({ order: e.target.value })}
          >
            {orderOptions.map(([value, title]) => (
              <option key={value} value={value}>
                {title}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="report-filter-footer">
        <small>
          بازه حداکثر ۳۶۶ روز؛ گزینه‌ها فقط از{" "}
          {learning ? "فعالیت‌های آغازشده" : "برنامه‌های قطعی"} در محدودهٔ اختیار
          شما خوانده می‌شوند.
        </small>
        <button type="submit" disabled={busy}>
          نمایش گزارش {label}
        </button>
      </div>
    </form>
  );
}
