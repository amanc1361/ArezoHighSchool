"use client";
import "../printing/printing.css";
import { PrintBrandLogo, PrintCenterTitle } from "../printing/PrintBrand";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { PrintContent, PrintScope, type PrintPayload } from "./PrintContent";
import { printEndpoint, printBack, type PrintRequest } from "./print-source";
import {
  read,
  date,
  datetime,
  type Export,
  type Overview,
  type LearningOverview,
} from "./types";
import "./report-print.css";
export function ReportPrintScreen({
  center,
  centerTitle,
  request,
}: {
  center: string;
  centerTitle: string;
  request: PrintRequest;
}) {
  const endpoint = printEndpoint(center, request);
  const [data, D] = useState<PrintPayload | null>(null),
    [busy, B] = useState(false),
    [error, E] = useState(""),
    [instructions, I] = useState(false),
    [printing, P] = useState(false);
  const generation = useRef(0),
    abort = useRef<AbortController | null>(null),
    intent = useRef(false);
  async function load(shouldPrint = false) {
    const version = ++generation.current;
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    intent.current = shouldPrint;
    D(null);
    E("");
    B(true);
    P(false);
    try {
      let payload: PrintPayload;
      if (request.kind === "individual") {
        const result = await read<Export>(endpoint, controller.signal);
        if (request.section === "attendance") {
          if (!result.attendance) throw Error("گزارش حضور در دسترس نیست.");
          payload = {
            kind: "individual",
            section: "attendance",
            report: result.attendance,
          };
        } else {
          if (!result.learning) throw Error("گزارش فعالیت‌ها در دسترس نیست.");
          payload = {
            kind: "individual",
            section: "learning",
            report: result.learning,
          };
        }
      } else if (request.kind === "attendance-overview")
        payload = {
          kind: request.kind,
          report: await read<Overview>(endpoint, controller.signal),
        };
      else
        payload = {
          kind: request.kind,
          report: await read<LearningOverview>(endpoint, controller.signal),
        };
      if (controller.signal.aborted || version !== generation.current) return;
      if (payload.report.rows.items.length !== payload.report.rows.total)
        throw Error(
          "فهرست کامل دریافت نشد؛ بازه یا فیلترها را محدودتر و دوباره دریافت کنید.",
        );
      D(payload);
      P(shouldPrint);
    } catch (e) {
      if (!controller.signal.aborted && version === generation.current) {
        intent.current = false;
        E(e instanceof Error ? e.message : "دریافت خروجی چاپ ممکن نشد.");
      }
    } finally {
      if (version === generation.current) B(false);
    }
  }
  useEffect(() => {
    void load();
    return () => {
      generation.current++;
      abort.current?.abort();
    };
  }, [endpoint]);
  useEffect(() => {
    if (!data || !intent.current) return;
    let active = true;
    const version = generation.current;
    const frames: number[] = [];
    (async () => {
      try {
        await document.fonts.ready;
        if (!active || version !== generation.current) return;
        frames.push(
          requestAnimationFrame(() => {
            frames.push(
              requestAnimationFrame(() => {
                if (!active || version !== generation.current) return;
                intent.current = false;
                try {
                  window.print();
                } finally {
                  P(false);
                }
              }),
            );
          }),
        );
      } catch {
        if (active) {
          intent.current = false;
          P(false);
          E("آماده‌سازی چاپ ممکن نشد؛ دوباره تلاش کنید.");
        }
      }
    })();
    return () => {
      active = false;
      frames.forEach((id) => cancelAnimationFrame(id));
    };
  }, [data]);
  const title =
    request.kind === "individual"
      ? request.section === "attendance"
        ? "گزارش حضور هنرجو"
        : "گزارش فعالیت‌ها و نتایج هنرجو"
      : request.kind === "attendance-overview"
        ? "نمای تجمیعی حضور"
        : "نمای تکالیف و نتایج";
  const report = data?.report;
  const zone = data
    ? data.kind === "individual"
      ? data.report.authority.timezone
      : data.report.timezone
    : "UTC";
  return (
    <div className="education-report-print">
      {/* Mount the page format with this document; named pages fragment tables
          into separate pages in Chromium even when space remains above. */}
      <style media="print">{`@page {
        size: A4 ${request.kind === "individual" ? "portrait" : "landscape"};
        margin: ${request.kind === "individual" ? "14mm 12mm" : "12mm"};
      }`}</style>
      <div className="education-print-controls">
        <Link prefetch={false} href={printBack(center, request)}>
          بازگشت به گزارش‌ها
        </Link>
        <h1>پیش‌نمایش چاپ / PDF</h1>
        <p>
          فهرست کامل فیلتر فعلی تا سقف ۵۰۰۰ ردیف دریافت می‌شود. برای ذخیرهٔ PDF
          از پنجرهٔ چاپ مرورگر استفاده کنید. قالب: A4{" "}
          {request.kind === "individual" ? "عمودی" : "افقی"}.
        </p>
        {request.kind === "individual" && request.section === "learning" && (
          <label>
            <input
              type="checkbox"
              checked={instructions}
              onChange={(e) => I(e.target.checked)}
              disabled={busy || printing}
            />
            راهنمای فعالیت‌ها در چاپ نمایش داده شود
          </label>
        )}
        <div className="education-print-actions">
          <button
            type="button"
            disabled={busy || printing}
            onClick={() => void load()}
          >
            دریافت دوباره
          </button>
          <button
            type="button"
            disabled={!data || busy || printing}
            onClick={() => void load(true)}
          >
            {printing ? "آماده‌سازی چاپ…" : "به‌روزرسانی و چاپ"}
          </button>
        </div>
        {busy && <p role="status">در حال دریافت خروجی کامل و بررسی دسترسی…</p>}
        {error && <p role="alert">{error}</p>}
      </div>
      {data && report && (
        <section
          className={
            "education-report-paper" +
            (data.kind === "individual" ? "" : " education-report-wide")
          }
          data-print-document
          aria-label="سند آمادهٔ چاپ"
        >
          <div className="education-print-heading"><PrintBrandLogo/>
            <p><PrintCenterTitle fallback={centerTitle}/></p>
            <h1>{title}</h1>
            {data.kind === "individual" && (
              <p>
                {data.report.authority.name} ·{" "}
                <bdi>{data.report.authority.student}</bdi>
              </p>
            )}
            <p>
              بازهٔ مؤثر:{" "}
              {report.query.startsOn > report.query.endsOn
                ? "خارج از محدودهٔ مجاز"
                : `${date(report.query.startsOn)} تا ${date(report.query.endsOn)}`}{" "}
              · {report.rows.total.toLocaleString("fa")} ردیف مطابق فیلتر
            </p>
            <p>
              زمان دریافت: {datetime(report.checkedAt, zone)} ·{" "}
              <bdi>{zone}</bdi>
            </p>
            {data.kind === "individual" && data.report.authority.family && (
              <p>
                محدودهٔ ارتباط ولی: {date(data.report.authority.startsOn)} تا{" "}
                {date(data.report.authority.endsOn)}
              </p>
            )}
            {data.kind !== "individual" && data.report.assignedOnly && (
              <p>محدود به ارائه‌های تخصیص‌یافتهٔ فعلی کاربر</p>
            )}
          </div>
          <PrintScope data={data} />
          <PrintContent data={data} instructions={instructions} />
          {!report.rows.items.length && (
            <p className="education-print-note">
              رکوردی مطابق فیلتر وجود ندارد. نبود رکورد به معنای غیبت، نمرهٔ صفر
              یا حضور کامل نیست.
            </p>
          )}
          <p className="education-print-footnote">
            این خروجی بر اساس سوابق قابل مشاهده در زمان دریافت تهیه شده است.
          </p>
        </section>
      )}
    </div>
  );
}
