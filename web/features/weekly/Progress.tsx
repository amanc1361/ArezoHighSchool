"use client";
import { normalizeDigits } from "../../lib/locale";
import type { Choice, Input, Pattern, Report } from "./types";
import { slotWindow } from "./types";
export function WeeklyProgress({
  value,
  pattern,
  offerings,
  classId,
  editable,
  onChange,
}: {
  value: Input;
  pattern: Pattern;
  offerings: Choice[];
  classId: string;
  editable: boolean;
  onChange: (goals: Input["goals"]) => void;
}) {
  const items = offerings.filter((o) => o.classId === classId && o.active);
  return (
    <section className="weekly-progress">
      <h2>ساعات هفتگی کلاس</h2>
      <p>
        هدف این هفته را به دقیقه تعیین کنید. ساعت مصوب کل دوره، هدف هفتگی نیست.
      </p>
      {items.length ? (
        items.map((o) => {
          const assigned = value.entries
              .filter((e) => e.offeringId === o.id)
              .reduce((n, e) => n + slotWindow(e, pattern).minutes, 0),
            goal = value.goals.find((g) => g.offeringId === o.id)?.minutes || 0;
          return (
            <article key={o.id}>
              <div>
                <strong>{o.title}</strong>
                <small>
                  مصوب کل دوره:{" "}
                  {(o.theoryMinutes + o.practicalMinutes).toLocaleString("fa")}{" "}
                  دقیقه
                </small>
              </div>
              <div className="weekly-progress-numbers">
                <span>تخصیص: {assigned.toLocaleString("fa")} دقیقه</span>
                <strong>
                  {goal
                    ? (assigned > goal
                        ? "بیش از هدف: " +
                          (assigned - goal).toLocaleString("fa")
                        : "مانده: " + (goal - assigned).toLocaleString("fa")) +
                      " دقیقه"
                    : "هدف تعیین نشده"}
                </strong>
              </div>
              <label>
                هدف هفتگی، دقیقه
                <input
                  aria-label={"هدف هفتگی " + o.title}
                  inputMode="numeric"
                  disabled={!editable}
                  value={goal || ""}
                  onChange={(e) => {
                    const text = normalizeDigits(e.target.value);
                    if (!/^\d*$/.test(text)) return;
                    const minutes = Number(text);
                    if (minutes > 10080) return;
                    onChange([
                      ...value.goals.filter((g) => g.offeringId !== o.id),
                      ...(minutes ? [{ offeringId: o.id, minutes }] : []),
                    ]);
                  }}
                />
              </label>
              <progress
                aria-label={"پوشش هدف " + o.title}
                value={goal ? Math.min(assigned, goal) : 0}
                max={goal || 1}
              />
            </article>
          );
        })
      ) : (
        <p>برای این کلاس در دورهٔ ساعت‌بندی، ارائهٔ فعالی تعریف نشده است.</p>
      )}
    </section>
  );
}
export function WeeklyReport({
  report,
  stale,
  onSelect,
}: {
  report: Report | null;
  stale: boolean;
  onSelect: (id: string) => void;
}) {
  return (
    <section className="weekly-report" aria-live="polite">
      <div className="weekly-section-heading">
        <h2>بررسی طرح هفتگی</h2>
        <span className="weekly-badge">پیش‌نویس</span>
      </div>
      {stale && (
        <p className="weekly-warning">
          جدول تغییر کرده است؛ نتیجهٔ قبلی معتبر نیست. دوباره بررسی کنید.
        </p>
      )}
      {!report ? (
        <p>پس از انتخاب درس‌ها، «بررسی طرح» را بزنید.</p>
      ) : (
        <>
          <p className="weekly-report-status">
            {report.blockers.length
              ? report.blockers.length.toLocaleString("fa") + " مانع در طرح"
              : "در بررسی هفتگی فعلی مانعی یافت نشد."}
          </p>
          {report.blockers.length > 0 && (
            <ul>
              {report.blockers.map((x, i) => (
                <li key={i}>
                  {x.entryId ? (
                    <button type="button" onClick={() => onSelect(x.entryId)}>
                      {x.message}
                    </button>
                  ) : (
                    x.message
                  )}
                </li>
              ))}
            </ul>
          )}
          <details>
            <summary>
              نکات بررسی ({report.warnings.length.toLocaleString("fa")})
            </summary>
            <ul>
              {report.warnings.map((x, i) => (
                <li key={i}>{x.message}</li>
              ))}
            </ul>
          </details>
        </>
      )}
      <p>
        این نتیجه، رزرو یا انتشار نیست. محدودیت‌های تاریخ‌دار و هنرجویان مشترک
        در مرحلهٔ جلسات واقعی بررسی می‌شوند.
      </p>
    </section>
  );
}
