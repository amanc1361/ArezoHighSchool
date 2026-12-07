"use client";
import { useEffect, useRef, useState } from "react";
import { PrintLink } from "./PrintLink";
import { OverviewFilters } from "./OverviewFilters";
import { LearningOverviewResults } from "./LearningOverviewResults";
import { OverviewResults } from "./OverviewResults";
import { overviewCSV, learningOverviewCSV } from "./export";
import { emptyOverview, overviewParams, safeDate } from "./overview-filters";
import {
  read,
  RequestError,
  date,
  datetime,
  type Context,
  type Overview,
  type OverviewQuery,
  type OverviewChoice,
  type LearningOverview,
} from "./types";
import "./reports.css";
export function OverviewScreen({
  center,
  initialQuery,
  mode = "attendance",
}: {
  center: string;
  initialQuery?: Partial<OverviewQuery>;
  mode?: "attendance" | "learning";
}) {
  const api = `/api/centers/${encodeURIComponent(center)}/reports`;
  const learning = mode === "learning",
    endpoint = api + (learning ? "/learning-overview" : "/overview");
  const label = learning ? "فعالیت‌ها و نتایج" : "حضور";
  const focusOptions = learning
    ? [
        ["missing", "دارای تکلیف بدون تحویل"],
        ["overdue", "دارای تکلیف مهلت‌گذشته"],
        ["unreleased", "دارای نتیجه منتشرنشده"],
        ["late", "دارای تحویل با تأخیر"],
        ["scored", "دارای نمره منتشرشده"],
      ]
    : [
        ["absent", "دارای غیبت قطعی"],
        ["late", "دارای تأخیر"],
        ["pending", "دارای دفتر نهایی‌نشده"],
      ];
  const orderOptions = learning
    ? [
        ["overdue", "بیشترین تکلیف مهلت‌گذشته"],
        ["missing", "بیشترین تکلیف بدون تحویل"],
        ["unreleased", "بیشترین نتیجه منتشرنشده"],
        ["name", "نام هنرجو"],
      ]
    : [
        ["absent", "بیشترین غیبت"],
        ["late", "بیشترین دقیقهٔ تأخیر"],
        ["name", "نام هنرجو"],
      ];
  const [context, C] = useState<Context | null>(null),
    [draft, F] = useState<OverviewQuery>(emptyOverview),
    [data, D] = useState<Overview | LearningOverview | null>(null),
    [busy, B] = useState(true),
    [error, E] = useState(""),
    [exporting, X] = useState(false),
    [retry, Retry] = useState(0),
    [modules, Modules] = useState<string[]>([]),
    [titles, T] = useState({ year: "", class: "", course: "" });
  const generation = useRef(0),
    exportAbort = useRef<AbortController | null>(null),
    focus = useRef(false),
    heading = useRef<HTMLHeadingElement>(null);
  function invalidate() {
    generation.current++;
    D(null);
    B(false);
    exportAbort.current?.abort();
    X(false);
  }
  async function load(q: OverviewQuery) {
    const version = ++generation.current;
    exportAbort.current?.abort();
    X(false);
    B(true);
    E("");
    D(null);
    try {
      const d = await read<Overview | LearningOverview>(
        endpoint + "?" + overviewParams(q),
      );
      if (version === generation.current) D(d);
    } catch (e) {
      if (version === generation.current) {
        E(e instanceof Error ? e.message : "دریافت نمای گزارش ممکن نشد.");
        if (e instanceof RequestError && [401, 403].includes(e.status)) C(null);
      }
    } finally {
      if (version === generation.current) B(false);
    }
  }
  useEffect(() => {
    const abort = new AbortController();
    C(null);
    D(null);
    E("");
    B(true);
    T({ year: "", class: "", course: "" });
    Modules([]);
    (async () => {
      try {
        const c = await read<Context>(api + "/context", abort.signal);
        if (abort.signal.aborted) return;
        if (!c.canSearch)
          throw Error(
            "نمای تجمیعی فقط برای کاربران دارای اختیار گزارش مرکز یا درس‌های تخصیص‌یافته فعال است.",
          );
        const start = new Date(c.today + "T12:00:00Z");
        start.setUTCDate(start.getUTCDate() - 29);
        const q = {
          ...emptyOverview,
          order: learning ? "overdue" : "absent",
          ...initialQuery,
          startsOn: safeDate(
            initialQuery?.startsOn,
            start.toISOString().slice(0, 10),
          ),
          endsOn: safeDate(initialQuery?.endsOn, c.today),
        };
        C(c);
        F(q);
        void load(q);
      } catch (e) {
        if (!abort.signal.aborted) {
          E(e instanceof Error ? e.message : "بررسی دسترسی ممکن نشد.");
          B(false);
        }
      }
    })();
    return () => {
      abort.abort();
      generation.current++;
      exportAbort.current?.abort();
    };
  }, [api, endpoint, initialQuery, retry]);
  useEffect(() => {
    if (data && focus.current) {
      focus.current = false;
      heading.current?.focus();
    }
  }, [data]);
  useEffect(() => {
    if (!learning || !context || !draft.offeringId) return;
    const abort = new AbortController();
    read<{ items: OverviewChoice[] }>(
      endpoint +
        "/options?" +
        overviewParams(draft, true) +
        "&kind=courses&q=" +
        encodeURIComponent(draft.offeringId),
      abort.signal,
    )
      .then((result) => {
        if (abort.signal.aborted) return;
        const selected = result.items.find((v) => v.id === draft.offeringId);
        Modules(selected?.modules || []);
        if (selected)
          T((previous) => ({ ...previous, course: selected.title }));
      })
      .catch((e) => {
        if (
          !abort.signal.aborted &&
          e instanceof RequestError &&
          [401, 403].includes(e.status)
        ) {
          invalidate();
          C(null);
          E(e.message);
        }
      });
    return () => abort.abort();
  }, [
    context,
    endpoint,
    learning,
    draft.offeringId,
    draft.yearId,
    draft.classId,
    draft.startsOn,
    draft.endsOn,
  ]);
  function change(value: Partial<OverviewQuery>) {
    invalidate();
    F({ ...draft, ...value, page: 1 });
  }
  function apply(q: OverviewQuery) {
    invalidate();
    F(q);
    focus.current = true;
    void load(q);
  }
  const options = (kind: string) =>
    endpoint + "/options?" + overviewParams(draft, true) + "&kind=" + kind;
  async function download() {
    if (!data) return;
    const abort = new AbortController();
    exportAbort.current?.abort();
    exportAbort.current = abort;
    const version = generation.current;
    X(true);
    E("");
    try {
      const result = await read<Overview | LearningOverview>(
        endpoint + "/export?" + overviewParams(data.query),
        abort.signal,
      );
      if (abort.signal.aborted || version !== generation.current) return;
      const url = URL.createObjectURL(
        new Blob(
          [
            learning
              ? learningOverviewCSV(result as LearningOverview)
              : overviewCSV(result as Overview),
          ],
          { type: "text/csv;charset=utf-8" },
        ),
      );
      const a = document.createElement("a");
      a.href = url;
      a.download = `${mode}-overview-${result.query.startsOn}-${result.query.endsOn}.csv`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      if (!abort.signal.aborted && version === generation.current) {
        D(null);
        E(e instanceof Error ? e.message : "خروجی آماده نشد.");
        if (e instanceof RequestError && [401, 403].includes(e.status)) C(null);
      }
    } finally {
      if (exportAbort.current === abort) X(false);
    }
  }
  return (
    <div className="student-report overview-page">
      {error && (
        <div className="report-error" role="alert">
          <p>{error}</p>
          <button type="button" onClick={() => Retry((v) => v + 1)}>
            بررسی دوبارهٔ دسترسی
          </button>
        </div>
      )}
      {context && (
        <OverviewFilters
          draft={draft}
          titles={titles}
          onTitlesChange={T}
          modules={modules}
          onModulesChange={Modules}
          learning={learning}
          label={label}
          busy={busy}
          focusOptions={focusOptions}
          orderOptions={orderOptions}
          options={options}
          onChange={change}
          onApply={apply}
        />
      )}
      {busy && <p role="status">در حال دریافت {label}…</p>}
      {data && (
        <section aria-label={"نتیجهٔ نمای " + label}>
          <div className="report-result-heading">
            <div>
              <h2 ref={heading} tabIndex={-1}>
                پیگیری {label} هنرجویان
              </h2>
              <p>
                {date(data.query.startsOn)} تا {date(data.query.endsOn)} ·{" "}
                {data.rows.total.toLocaleString("fa")} هنرجو با فیلتر فعلی
              </p>
            </div>
            <button
              type="button"
              className="report-secondary"
              disabled={exporting || !data.canExport || !data.rows.total}
              onClick={() => void download()}
            >
              {exporting ? "آماده‌سازی…" : "خروجی CSV همهٔ هنرجویان"}
            </button>
            {data.canExport && (
              <PrintLink
                center={center}
                request={{
                  kind: learning ? "learning-overview" : "attendance-overview",
                  query: data.query,
                }}
              />
            )}
          </div>
          <p className="report-note">
            {data.assignedOnly
              ? "این نما فقط ارائه‌های تخصیص‌یافتهٔ فعلی شما را شامل می‌شود."
              : "این نما سوابق مجاز مرکز را نشان می‌دهد."}{" "}
            {learning
              ? "فقط فعالیت‌های آغازشده و نتایج منتشرشده وارد گزارش می‌شوند. این نما کارنامهٔ رسمی نیست."
              : "دفتر نهایی‌نشده غیبت نیست. درصد حضور مانند گزارش فردی، غیبت موجه را در مخرج شامل می‌شود."}
          </p>
          {!data.canExport && (
            <p className="report-note">
              دریافت فایل به اختیار مستقل خروجی گزارش نیاز دارد.
            </p>
          )}
          {learning ? (
            <LearningOverviewResults
              center={center}
              data={data as LearningOverview}
              onFocus={(value) => {
                if (value !== data.query.focus)
                  apply({ ...data.query, focus: value, page: 1 });
              }}
              onPage={(page) => apply({ ...data.query, page })}
            />
          ) : (
            <OverviewResults
              center={center}
              data={data as Overview}
              onFocus={(value) => {
                if (value !== data.query.focus)
                  apply({ ...data.query, focus: value, page: 1 });
              }}
              onPage={(page) => apply({ ...data.query, page })}
            />
          )}
          <small>
            زمان دریافت: {datetime(data.checkedAt, data.timezone)} · خروجی تا
            سقف ۵۰۰۰ هنرجو و با همین فیلترهاست.
          </small>
        </section>
      )}
    </div>
  );
}
