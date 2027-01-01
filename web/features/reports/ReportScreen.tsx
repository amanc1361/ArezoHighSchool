"use client";
import { SkeletonRows } from "../workspace/Skeleton";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { AsyncRecordPicker } from "../../components/forms/AsyncRecordPicker";
import { PersianDateField } from "../../components/forms/PersianDateField";
import { Pagination } from "../attendance/Pagination";
import { AttendanceResults, LearningResults } from "./Results";
import { AttendanceTrend } from "./AttendanceTrend";
import { PrintLink } from "./PrintLink";
import { reportCSV } from "./export";
import {
  read,
  RequestError,
  params,
  date,
  datetime,
  attendanceStatuses,
  learningStatuses,
  type Context,
  type Authority,
  type Student,
  type Course,
  type Attendance,
  type Learning,
  type Filters,
  type Export,
} from "./types";
import "./reports.css";
const initial: Filters = {
  yearId: "",
  classId: "",
  startsOn: "",
  endsOn: "",
  offeringId: "",
  module: 0,
  status: "",
};
function startOfWindow(today: string) {
  const d = new Date(today + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() - 29);
  return d.toISOString().slice(0, 10);
}
export function ReportScreen({
  center,
  child,
  selectedStudent,
  initialFilters,
  initialSection = "attendance",
}: {
  center: string;
  child?: string;
  selectedStudent?: string;
  initialFilters?: Partial<Filters>;
  initialSection?: "attendance" | "learning";
}) {
  const api = `/api/centers/${encodeURIComponent(center)}/reports`,
    family = !!child;
  const [context, C] = useState<Context | null>(null),
    [student, S] = useState(child || selectedStudent || ""),
    [studentTitle, ST] = useState(""),
    [authority, A] = useState<Authority | null>(null),
    [filters, F] = useState<Filters>(initial),
    [course, CourseValue] = useState<Course | null>(null),
    [weekOrigin, WeekOrigin] = useState<Filters | null>(null),
    [section, Section] = useState<"attendance" | "learning">(initialSection),
    [data, D] = useState<Attendance | Learning | null>(null),
    [busy, B] = useState(false),
    [error, E] = useState(""),
    [exporting, X] = useState(false),
    [ready, R] = useState(false),
    [sheet, setSheet] = useState(false),
    [refresh, Refresh] = useState(0);
  const resultHeading = useRef<HTMLHeadingElement>(null),
    focusResult = useRef(false),
    generation = useRef(0),
    life = useRef(0),
    exportAbort = useRef<AbortController | null>(null);
  const target =
    api + `/${family ? "family" : "students"}/` + encodeURIComponent(student);
  useEffect(() => {
    const abort = new AbortController();
    const version = ++life.current;
    R(false);
    A(null);
    D(null);
    E("");
    CourseValue(null);
    WeekOrigin(null);
    (async () => {
      try {
        if (family) {
          const a = await read<Authority>(
            api + "/family/" + encodeURIComponent(child!),
            abort.signal,
          );
          if (abort.signal.aborted) return;
          ST(a.name);
          F({ ...initial, startsOn: startOfWindow(a.today), endsOn: a.today, ...initialFilters });
          Section(a[initialSection] ? initialSection : a.attendance ? "attendance" : "learning");
          if (!a.attendance && !a.learning)
            throw Error(
              "برای این ارتباط، گزارش حضور یا فعالیت‌ها فعال نشده است.",
            );
        } else {
          const c = await read<Context>(api + "/context", abort.signal);
          if (abort.signal.aborted) return;
          C(c);
          S((previous) =>
            c.canSearch ? selectedStudent || previous : c.selfStudent,
          );
          F({
            ...initial,
            startsOn: startOfWindow(c.today),
            endsOn: c.today,
            ...initialFilters,
          });
        }
        R(true);
      } catch (e) {
        if (!abort.signal.aborted)
          E(e instanceof Error ? e.message : "خطا در دریافت دسترسی");
      }
    })();
    return () => {
      abort.abort();
      if (life.current === version) life.current++;
      exportAbort.current?.abort();
    };
  }, [api, child, family, refresh, selectedStudent, initialFilters]);
  useEffect(() => {
    if (!ready || !student) return;
    const abort = new AbortController();
    A(null);
    D(null);
    E("");
    read<Authority>(target, abort.signal)
      .then((a) => {
        if (abort.signal.aborted) return;
        A(a);
        if (!a[section]) Section(a.attendance ? "attendance" : "learning");
      })
      .catch((e) => {
        if (!abort.signal.aborted) E(e.message);
      });
    return () => abort.abort();
  }, [target, ready, refresh]);
  useEffect(() => {
    if (!ready || !authority || !filters.offeringId || course) return;
    const abort = new AbortController();
    read<{ items: Course[] }>(
      target +
        "/courses?" +
        params(filters) +
        "&q=" +
        encodeURIComponent(filters.offeringId),
      abort.signal,
    )
      .then((result) => {
        if (abort.signal.aborted) return;
        const selected = result.items.find((c) => c.id === filters.offeringId);
        if (selected) CourseValue(selected);
      })
      .catch((e) => {
        if (
          !abort.signal.aborted &&
          e instanceof RequestError &&
          [401, 403].includes(e.status)
        ) {
          A(null);
          D(null);
          E(e.message);
        }
      });
    return () => abort.abort();
  }, [
    ready,
    authority,
    target,
    filters.offeringId,
    filters.startsOn,
    filters.endsOn,
    filters.yearId,
    filters.classId,
    course,
  ]);
  async function load(p = 1, selection: Filters = filters) {
    if (!authority || !student) return;
    const version = ++generation.current;
    B(true);
    E("");
    D(null);
    try {
      const d = await read<Attendance | Learning>(
        target + "/" + section + "?" + params(selection, p),
      );
      if (version === generation.current) D(d);
    } catch (e) {
      if (version === generation.current) {
        E(e instanceof Error ? e.message : "دریافت گزارش ممکن نشد.");
        if (e instanceof RequestError && [401, 403].includes(e.status)) A(null);
      }
    } finally {
      if (version === generation.current) B(false);
    }
  }
  useEffect(() => {
    if (authority && ready) void load();
    return () => {
      generation.current++;
    };
  }, [authority, ready, section]);
  useEffect(() => {
    if (data && focusResult.current) {
      focusResult.current = false;
      resultHeading.current?.focus();
    }
  }, [data]);
  useEffect(() => {
    if (!data || !family) return;
    const record = new URLSearchParams(window.location.search).get("record");
    if (record) {
      const target = document.getElementById("report-record-" + record);
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: "center" });
    }
  }, [data, family]);
  function invalidate() {
    generation.current++;
    D(null);
    B(false);
    exportAbort.current?.abort();
    X(false);
  }
  function change(v: Partial<Filters>) {
    WeekOrigin(null);
    invalidate();
    F({ ...filters, ...v });
  }
  async function exportData() {
    if (!data) return;
    const abort = new AbortController();
    exportAbort.current?.abort();
    exportAbort.current = abort;
    const version = life.current;
    X(true);
    E("");
    try {
      const result = await read<Export>(
        target +
          "/export?" +
          params({ ...filters, ...data.query }) +
          "&section=" +
          section,
        abort.signal,
      );
      if (abort.signal.aborted || version !== life.current) return;
      const url = URL.createObjectURL(
        new Blob([reportCSV(result)], { type: "text/csv;charset=utf-8" }),
      );
      const a = document.createElement("a");
      a.href = url;
      a.download = `${section}-${student}-${data.query.startsOn}-${data.query.endsOn}.csv`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      if (!abort.signal.aborted) {
        D(null);
        if (e instanceof RequestError && [401, 403].includes(e.status)) A(null);
        E(e instanceof Error ? e.message : "خروجی آماده نشد.");
      }
    } finally {
      if (exportAbort.current === abort) X(false);
    }
  }
  useEffect(() => {
    if (!sheet) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [sheet]);
  const statuses =
    section === "attendance" ? attendanceStatuses : learningStatuses;
  const filterSummary =
    (filters.startsOn && filters.endsOn
      ? `${date(filters.startsOn)} تا ${date(filters.endsOn)}`
      : "بازهٔ گزارش") +
    (course?.title ? " · " + course.title : "") +
    (filters.status ? " · " + statuses[filters.status] : "");
  return (
    <div className="student-report">
      {!family && !selectedStudent && context?.canSearch && (
        <div className="report-student-select">
          <AsyncRecordPicker<Student>
            endpoint={api + "/students"}
            label="انتخاب هنرجو"
            value={student}
            selectedTitle={studentTitle}
            onChange={(s) => {
              invalidate();
              A(null);
              CourseValue(null);
              WeekOrigin(null);
              S(s.id);
              ST(s.title);
              F({ ...filters, offeringId: "", module: 0, status: "" });
            }}
          />
          <p>
            جست‌وجو بر اساس نام یا نام کاربری؛ فقط هنرجویان در محدودهٔ دسترسی
            شما.
          </p>
        </div>
      )}
      {error && (
        <div className="report-error" role="alert">
          <p>{error}</p>
          <button type="button" onClick={() => Refresh((v) => v + 1)}>
            بررسی دوبارهٔ دسترسی
          </button>
        </div>
      )}
      {!ready && !error && <SkeletonRows count={5} label="در حال بررسی دسترسی" />}
      {ready && !student && (
        <div className="report-empty">
          <h2>گزارش کدام هنرجو را می‌خواهید؟</h2>
          <p>برای مشاهدهٔ حضور و نتایج، ابتدا هنرجو را انتخاب کنید.</p>
        </div>
      )}
      {authority && (
        <>
          <div className="report-person">
            <div>
              <small>{family ? "گزارش فرزند" : "گزارش فردی"}</small>
              <h2>{authority.name}</h2>
 {!family&&context?.canSearch&&<Link className="insight-person-link" href={`/workspace/${center}/reports/insights?source=learning&student=${encodeURIComponent(authority.student)}&startsOn=${filters.startsOn}&endsOn=${filters.endsOn}`}>نمودار پیشرفت این هنرجو</Link>}
            </div>
            <div>
              <span>
                {authority.timezone === "Asia/Tehran" ? "همهٔ ساعت‌ها به وقت تهران" : "منطقهٔ زمانی مرکز: " + authority.timezone}
              </span>
              {family && (
                <p>
                  سوابق مجاز: {date(authority.startsOn)} تا{" "}
                  {date(authority.endsOn)}
                </p>
              )}
            </div>
          </div>
          {(filters.yearId || filters.classId) && (
            <div className="report-scope-context">
              <p>
                این گزارش به سال و کلاس انتخاب‌شده در نمای تجمیعی محدود است.
              </p>
              <button
                className="report-secondary"
                type="button"
                onClick={() => {
                  CourseValue(null);
                  change({
                    yearId: "",
                    classId: "",
                    offeringId: "",
                    module: 0,
                  });
                }}
              >
                برداشتن محدودیت سال و کلاس
              </button>
            </div>
          )}
          <nav className="report-tabs" aria-label="بخش گزارش">
            {authority.attendance && (
              <button
                type="button"
                aria-pressed={section === "attendance"}
                onClick={() => {
                  if (section === "attendance") return;
                  WeekOrigin(null);
                  invalidate();
                  F({ ...filters, status: "", module: 0 });
                  Section("attendance");
                }}
              >
                حضور در جلسات
              </button>
            )}
            {authority.learning && (
              <button
                type="button"
                aria-pressed={section === "learning"}
                onClick={() => {
                  if (section === "learning") return;
                  WeekOrigin(null);
                  invalidate();
                  F({ ...filters, status: "" });
                  Section("learning");
                }}
              >
                فعالیت‌ها و نتایج
              </button>
            )}
          </nav>
          <div className="m2-filterbar">
            <button
              type="button"
              className="m2-filter-summary"
              aria-haspopup="dialog"
              aria-expanded={sheet}
              onClick={() => setSheet(true)}
            >
              <span>{filterSummary}</span>
            </button>
            <button
              type="button"
              className="m2-filter-open"
              data-active={Boolean(filters.offeringId || filters.status || filters.module)}
              aria-label="فیلتر گزارش"
              aria-haspopup="dialog"
              aria-expanded={sheet}
              onClick={() => setSheet(true)}
            >
              فیلتر
            </button>
          </div>
          {sheet && (
            <button
              type="button"
              className="m2-sheet-backdrop"
              aria-label="بستن فیلتر"
              onClick={() => setSheet(false)}
            />
          )}
          <form
            className="report-filters m2-filter-form"
            data-open={sheet}
            data-sheet-title="فیلتر گزارش"
            aria-label="فیلتر گزارش"
            onKeyDown={(e) => {
              if (e.key === "Escape") setSheet(false);
            }}
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              setSheet(false);
              focusResult.current = true;
              void load();
            }}
          >
            <button
              type="button"
              className="m2-sheet-close"
              aria-label="بستن فیلتر"
              onClick={() => setSheet(false)}
            >
              ×
            </button>
            <div className="report-filter-grid">
              <PersianDateField
                label="از تاریخ"
                value={filters.startsOn}
                onChange={(startsOn) => change({ startsOn })}
              />
              <PersianDateField
                label="تا تاریخ"
                value={filters.endsOn}
                onChange={(endsOn) => change({ endsOn })}
              />
              <div className="m2-sheet-wide">
                <AsyncRecordPicker<Course>
                  endpoint={target + "/courses?" + params(filters)}
                  label="درس و کلاس"
                  value={filters.offeringId}
                  selectedTitle={
                    course?.title ||
                    (filters.offeringId
                      ? "ارائهٔ انتخاب‌شده در نمای تجمیعی"
                      : "")
                  }
                  onChange={(c) => {
                    CourseValue(c);
                    change({ offeringId: c.id, module: 0 });
                  }}
                />
                {filters.offeringId && (
                  <button
                    className="report-clear"
                    type="button"
                    onClick={() => {
                      CourseValue(null);
                      change({ offeringId: "", module: 0 });
                    }}
                  >
                    همهٔ درس‌ها
                  </button>
                )}
              </div>
              <label className="m2-sheet-wide">
                وضعیت
                <select
                  aria-label="وضعیت گزارش"
                  value={filters.status}
                  onChange={(e) => change({ status: e.target.value })}
                >
                  <option value="">همهٔ وضعیت‌ها</option>
                  {Object.entries(statuses).map(([v, t]) => (
                    <option key={v} value={v}>
                      {t}
                    </option>
                  ))}
                </select>
              </label>
              {section === "learning" && !!course?.modules.length && (
                <label className="m2-sheet-wide">
                  پودمان
                  <select
                    aria-label="پودمان گزارش"
                    value={filters.module}
                    onChange={(e) => change({ module: Number(e.target.value) })}
                  >
                    <option value={0}>همهٔ پودمان‌ها</option>
                    {course.modules.map((t, i) => (
                      <option key={i} value={i + 1}>
                        {t}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
            <div className="report-filter-footer">
              <small>
                بازهٔ گزارش حداکثر ۳۶۶ روز است.{" "}
                {family && "سوابق خارج از محدودهٔ ارتباط نمایش داده نمی‌شوند."}
              </small>
              <button type="submit" disabled={busy}>
                نمایش گزارش
              </button>
            </div>
          </form>
          {busy && <SkeletonRows count={4} label="در حال دریافت گزارش" />}
          {data && (
            <section aria-label="نتیجهٔ گزارش">
              <div className="report-result-heading">
                <div>
                  <h2 ref={resultHeading} tabIndex={-1}>
                    {section === "attendance"
                      ? "گزارش حضور"
                      : "گزارش فعالیت‌ها و نتایج"}
                  </h2>
                  <p>
                    بازهٔ مؤثر:{" "}
                    {data.query.startsOn > data.query.endsOn
                      ? "خارج از محدودهٔ مجاز"
                      : `${date(data.query.startsOn)} تا ${date(data.query.endsOn)}`}{" "}
                    · {data.rows.total.toLocaleString("fa")} ردیف با فیلتر فعلی
                  </p>
                </div>
                <button
                  type="button"
                  className="report-secondary"
                  disabled={
                    exporting || !data.rows.total || !data.authority.canExport
                  }
                  onClick={() => void exportData()}
                >
                  {exporting ? "آماده‌سازی…" : "دریافت CSV همهٔ ردیف‌ها"}
                </button>
                {data.authority.canExport && (["weekly","monthly","yearly"] as const).map((period) => (
                  <a key={period} className="report-print-link" target="_blank" rel="noopener noreferrer" href={`/workspace/${encodeURIComponent(center)}/reports/report-card?period=${period}&student=${encodeURIComponent(data.authority.student)}&family=${data.authority.family ? 1 : 0}`}>
                    چاپ کارنامهٔ {period === "weekly" ? "هفتگی" : period === "monthly" ? "ماهانه" : "سالانه"}
                  </a>
                ))}
                {data.authority.canExport && (
                  <PrintLink
                    center={center}
                    request={{
                      kind: "individual",
                      student: data.authority.student,
                      family: data.authority.family,
                      section,
                      query: data.query,
                    }}
                  />
                )}
              </div>
              {!data.authority.canExport && (
                <p className="report-note">
                  برای دریافت فایل، اختیار مستقل «خروجی گزارش» لازم است.
                </p>
              )}
              <p className="report-note">
                آمار مربوط به تمام بازه و درس انتخاب‌شده است؛ فیلتر وضعیت فقط
                فهرست و خروجی را محدود می‌کند.
              </p>
              {section === "attendance" ? (
                <>
                  {weekOrigin && (
                    <button
                      type="button"
                      className="report-secondary"
                      onClick={() => {
                        focusResult.current = true;
                        const previous = weekOrigin;
                        WeekOrigin(null);
                        invalidate();
                        F(previous);
                        void load(1, previous);
                      }}
                    >
                      بازگشت به بازهٔ قبل از انتخاب هفته
                    </button>
                  )}
                  <AttendanceTrend
                    data={data as Attendance}
                    onSelect={(startsOn, endsOn) => {
                      focusResult.current = true;
                      const selected = {
                        ...filters,
                        startsOn,
                        endsOn,
                        status: "",
                      };
                      invalidate();
                      WeekOrigin((previous) => previous ?? filters);
                      F(selected);
                      void load(1, selected);
                    }}
                  />
                  <AttendanceResults data={data as Attendance} />
                </>
              ) : (
                <LearningResults
                  data={data as Learning}
                  onStatus={(status) => {
                    if (status === data.query.status) return;
                    focusResult.current = true;
                    const selected = { ...filters, status };
                    invalidate();
                    F(selected);
                    void load(1, selected);
                  }}
                />
              )}
              {!data.rows.items.length && (
                <div className="report-empty">
                  <h3>رکوردی با این فیلترها پیدا نشد</h3>
                  <p>
                    بازه، درس و وضعیت را بررسی کنید. نبود رکورد به معنای غیبت یا
                    نمرهٔ صفر نیست.
                  </p>
                </div>
              )}
              <Pagination
                page={data.rows.page}
                total={data.rows.total}
                size={data.rows.pageSize}
                disabled={busy}
                onChange={(p) => {
                  focusResult.current = true;
                  void load(p);
                }}
                label="صفحه‌بندی گزارش"
              />
              <small>
                زمان دریافت: {datetime(data.checkedAt, authority.timezone)} ·
                خروجی CSV شامل تمام ردیف‌های همین فیلتر تا سقف ۵۰۰۰ ردیف است.
              </small>
            </section>
          )}
        </>
      )}
    </div>
  );
}
