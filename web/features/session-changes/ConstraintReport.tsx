import type { Report } from "./types";
export function ConstraintReport({ report }: { report: Report }) {
  return (
    <section className="change-report" aria-live="polite">
      <h2>
        {report.feasible
          ? "مانعی در بررسی فعلی یافت نشد"
          : `${report.blockers.length.toLocaleString("fa")} مانع نیازمند اصلاح`}
      </h2>
      <p>ثبت نهایی، همین قواعد را دوباره بررسی می‌کند. این گزارش رزرو نیست.</p>
      {report.minutes > 0 && (
        <p>
          {report.minutes.toLocaleString("fa")} دقیقه تدریس ·{" "}
          {report.participants.toLocaleString("fa")} هنرجوی ثابت جلسه
        </p>
      )}
      {report.blockers.length > 0 && (
        <ul>
          {report.blockers.map((x, i) => (
            <li key={i}>{x.message}</li>
          ))}
        </ul>
      )}
      {report.warnings.length > 0 && (
        <details>
          <summary>توضیحات بررسی</summary>
          <ul>
            {report.warnings.map((x, i) => (
              <li key={i}>{x.message}</li>
            ))}
          </ul>
        </details>
      )}
      <small>
        بررسی در{" "}
        {new Date(report.checkedAt).toLocaleString("fa-IR", { timeZone: report.timezone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false })}
      </small>
    </section>
  );
}
