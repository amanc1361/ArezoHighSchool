import type { Report } from "./types";
export function ReportPanel({
  report,
  stale,
  busy,
  error,
  onCheck,
}: {
  report?: Report;
  stale: boolean;
  busy: boolean;
  error: string;
  onCheck: () => void;
}) {
  return (
    <aside className="session-report" id="session-report">
      <span className="session-eyebrow">بررسی برنامه‌ریزی</span>
      <h2>وضعیت این پیش‌نویس</h2>
      <p className="session-help">
        پیش‌نویس برای هنرجو و ولی نمایش داده نمی‌شود و منبعی را رزرو نمی‌کند.
      </p>
      <button
        type="button"
        className="session-check-button"
        disabled={busy}
        onClick={onCheck}
      >
        {busy ? "در حال بررسی…" : "بررسی دوبارهٔ موانع"}
      </button>
      {error && (
        <p role="alert" className="session-error">
          {error}
        </p>
      )}
      {stale && (
        <p role="status" className="session-notice">
          اطلاعات فرم تغییر کرده است؛ نتیجهٔ قبلی معتبر نیست. دوباره بررسی کنید.
        </p>
      )}
      {!report && !stale && !busy && (
        <div className="session-report-empty">
          ارائه، دبیران، فضا و زمان را کامل کنید تا نتیجهٔ بررسی نمایش داده شود.
        </div>
      )}
      {report && (
        <div
          className={
            stale ? "session-report-content stale" : "session-report-content"
          }
        >
          <div
            className={
              report.feasible
                ? "session-result ready"
                : "session-result blocked"
            }
          >
            <strong>
              {stale
                ? "نیازمند بررسی دوباره"
                : report.feasible
                  ? "مانعی در بررسی فعلی یافت نشد"
                  : report.blockers.length.toLocaleString("fa") +
                    " مانع نیازمند اصلاح"}
            </strong>
            <small>وضعیت قطعی انتشار یا رزرو نیست.</small>
          </div>
          <dl className="session-report-metrics">
            <div>
              <dt>مدت جلسه</dt>
              <dd>{report.minutes.toLocaleString("fa")} دقیقه</dd>
            </div>
            <div>
              <dt>هنرجوی دارای انتخاب واحد</dt>
              <dd>{report.participants.toLocaleString("fa")} نفر</dd>
            </div>
          </dl>
          {!!report.blockers.length && (
            <section>
              <h3>موانع</h3>
              <ul>
                {report.blockers.map((issue, i) => (
                  <li key={issue.code + i}>{issue.message}</li>
                ))}
              </ul>
            </section>
          )}
          {!!report.warnings.length && (
            <section className="session-warnings">
              <h3>نکات بررسی</h3>
              <ul>
                {report.warnings.map((issue, i) => (
                  <li key={issue.code + i}>{issue.message}</li>
                ))}
              </ul>
            </section>
          )}
          <small className="session-checked-at">
            بررسی در{" "}
            {new Date(report.checkedAt).toLocaleString("fa-IR", { timeZone: report.timezone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false })}
          </small>
        </div>
      )}
    </aside>
  );
}
