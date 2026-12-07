"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { PersianDateField } from "../../components/forms/PersianDateField";
import { addDays } from "../../lib/persian-date";
import type { components } from "../identity/schema";
import { date, clock, type Pattern } from "./types";
type Preview = components["schemas"]["OccurrencePreview"];
const labels = {
  checked: "بررسی‌شده در این صفحه",
  blocked: "دارای مانع",
  skipped: "کنارگذاشته‌شده به علت تعطیلی",
};
export function Occurrences({
  center,
  id,
  revision,
  pattern,
  dirty,
}: {
  center: string;
  id: string;
  revision: number;
  pattern: Pattern;
  dirty: boolean;
}) {
  const [startsOn, S] = useState(pattern.startsOn),
    [endsOn, E] = useState(() => {
      const end = addDays(pattern.startsOn, 6);
      return end > pattern.endsOn ? pattern.endsOn : end;
    }),
    [data, D] = useState<Preview | null>(null),
    [busy, B] = useState(false),
    [error, X] = useState(""),
    [stale, Stale] = useState(false),
    abort = useRef<AbortController | null>(null),
    generation = useRef(0);
  useEffect(() => {
    abort.current?.abort();
    generation.current++;
    D(null);
    X("");
    B(false);
    return () => abort.current?.abort();
  }, [id, revision, dirty]);
  function dates(start: string, end: string) {
    abort.current?.abort();
    generation.current++;
    S(start);
    E(end);
    D(null);
    X("");
    B(false);
  }
  async function preview(page = 1) {
    if (dirty || busy) return;
    X("");
    if (!startsOn || !endsOn || startsOn > endsOn) {
      X("بازهٔ تاریخ را کامل و به ترتیب وارد کنید.");
      return;
    }
    const controller = new AbortController();
    abort.current?.abort();
    abort.current = controller;
    const current = ++generation.current;
    B(true);
    try {
      const r = await fetch(
          "/api/centers/" +
            encodeURIComponent(center) +
            "/weekly-plans/" +
            id +
            "/preview",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            cache: "no-store",
            signal: controller.signal,
            body: JSON.stringify({
              expectedRevision: revision,
              startsOn,
              endsOn,
              page,
            }),
          },
        ),
        value = await r.json();
      if (current !== generation.current) return;
      if (!r.ok) {
        if (r.status === 409) Stale(true);
        throw Error(value.message || "دریافت پیش‌نمایش انجام نشد.");
      }
      D(value);
    } catch (e) {
      if (!controller.signal.aborted && current === generation.current)
        X(e instanceof Error ? e.message : "دریافت پیش‌نمایش انجام نشد.");
    } finally {
      if (current === generation.current) B(false);
    }
  }
  function submit(e: FormEvent) {
    e.preventDefault();
    void preview();
  }
  return (
    <section className="weekly-occurrences">
      <div className="weekly-section-heading">
        <div>
          <span className="weekly-eyebrow">پیش از رزرو و انتشار</span>
          <h2>پیش‌نمایش جلسات تاریخ‌دار</h2>
        </div>
        <span className="weekly-badge">
          نسخهٔ {revision.toLocaleString("fa")}
        </span>
      </div>
      <p>
        بازهٔ شمسی را انتخاب کنید تا تکرارهای برنامه به تاریخ‌های واقعی تبدیل و
        جلسه‌های این صفحه بررسی شوند. این پیش‌نمایش جلسه‌ای ذخیره یا رزرو
        نمی‌کند.
      </p>
      {dirty && (
        <p className="weekly-warning" role="status">
          ابتدا تغییرات جدول را ذخیره و فرم جلسه را ببندید؛ پیش‌نمایش از نسخهٔ
          ذخیره‌شده ساخته می‌شود.
        </p>
      )}
      <form
        onSubmit={submit}
        className="occurrence-range"
        aria-label="بازهٔ پیش‌نمایش جلسات"
      >
        <fieldset disabled={dirty || busy || stale}>
          <PersianDateField
            label="از تاریخ پیش‌نمایش"
            value={startsOn}
            onChange={(v) => dates(v, endsOn)}
            min={pattern.startsOn}
            max={pattern.endsOn}
          />
          <PersianDateField
            label="تا تاریخ پیش‌نمایش"
            value={endsOn}
            onChange={(v) => dates(startsOn, v)}
            min={pattern.startsOn}
            max={pattern.endsOn}
          />
          <button disabled={dirty || busy || stale}>
            {busy ? "در حال بررسی…" : "ساخت پیش‌نمایش تاریخ‌دار"}
          </button>
        </fieldset>
      </form>
      {error && (
        <p className="weekly-error" role="alert">
          {error}
        </p>
      )}
      {stale && (
        <button
          type="button"
          className="secondary"
          onClick={() => window.location.reload()}
        >
          بازخوانی نسخهٔ جدید طرح
        </button>
      )}
      {data && !dirty && (
        <>
          <div className="occurrence-summary">
            <div>
              <strong>{data.total.toLocaleString("fa")}</strong>
              <span>نوبت در کل بازه</span>
            </div>
            <div>
              <strong>{data.skipped.toLocaleString("fa")}</strong>
              <span>تعطیلی تمام‌روز</span>
            </div>
            <div>
              <strong>{data.teachingMinutes.toLocaleString("fa")}</strong>
              <span>دقیقهٔ پیشنهادی پس از تعطیلات</span>
            </div>
          </div>
          <p className="occurrence-scope">
            نتیجهٔ موانع فقط برای {data.items.length.toLocaleString("fa")} موردِ
            صفحهٔ {data.page.toLocaleString("fa")} است؛ تعداد کل بازه، تأیید
            آماده‌بودن همهٔ جلسات نیست. بررسی در{" "}
            {new Date(data.checkedAt).toLocaleString("fa-IR", {
              timeZone: data.timezone,
            })}
            .
          </p>
          {data.planBlockers.length > 0 && (
            <details className="occurrence-plan-issues">
              <summary>
                موانع پایهٔ طرح ({data.planBlockers.length.toLocaleString("fa")})
              </summary>
              <ul>
                {data.planBlockers.map((x, i) => (
                  <li key={i}>{x.message}</li>
                ))}
              </ul>
              <p>
                گزارش پایهٔ هفتگی و نتیجهٔ تاریخ‌دار مستقل‌اند؛ استثنای یک روز
                ممکن است با الگوی هفتگی متفاوت باشد.
              </p>
            </details>
          )}
          {data.items.length ? (
            <div className="occurrence-list" aria-label="جلسات تاریخ‌دار">
              {data.items.map((item) => (
                <article
                  key={item.date + ":" + item.entryId}
                  className={"occurrence-card occurrence-" + item.status}
                >
                  <header>
                    <div>
                      <strong>{date(item.date)}</strong>
                      <bdi>
                        {clock(item.startMinute)}–{clock(item.endMinute)}
                      </bdi>
                    </div>
                    <span className="weekly-badge">{labels[item.status]}</span>
                  </header>
                  <h3>
                    {item.offeringTitle} · {item.classTitle}
                  </h3>
                  <div className="occurrence-meta">
                    <span>{item.instructorTitles.join("، ")}</span>
                    <span>{item.spaceTitle}</span>
                    <span>
                      {item.lessonKind === "theory" ? "نظری" : "عملی"} ·{" "}
                      {item.teachingMinutes.toLocaleString("fa")} دقیقه تدریس
                    </span>
                    {item.status !== "skipped" && (
                      <span>
                        {item.participants.toLocaleString("fa")} هنرجوی معتبر در
                        این تاریخ
                      </span>
                    )}
                  </div>
                  {item.status === "skipped" ? (
                    <p>
                      تعطیلی مدرسه: {item.skipReason}. این زمان به‌صورت خودکار
                      به روز دیگری منتقل نشده است.
                    </p>
                  ) : (
                    <>
                      {item.blockers.length > 0 && (
                        <ul className="occurrence-blockers">
                          {item.blockers.map((x, i) => (
                            <li key={i}>{x.message}</li>
                          ))}
                        </ul>
                      )}
                      {item.warnings.length > 0 && (
                        <details>
                          <summary>
                            نکات بررسی (
                            {item.warnings.length.toLocaleString("fa")})
                          </summary>
                          <ul>
                            {item.warnings.map((x, i) => (
                              <li key={i}>{x.message}</li>
                            ))}
                          </ul>
                        </details>
                      )}
                    </>
                  )}
                </article>
              ))}
            </div>
          ) : (
            <div className="weekly-empty">
              در این بازه جلسه‌ای مطابق روزهای برنامه وجود ندارد.
            </div>
          )}
          <nav
            className="weekly-pagination"
            aria-label="صفحه‌بندی جلسات تاریخ‌دار"
          >
            <button
              type="button"
              className="secondary"
              disabled={busy || data.page <= 1}
              onClick={() => void preview(data.page - 1)}
            >
              صفحهٔ قبل جلسات
            </button>
            <span>
              صفحهٔ {data.page.toLocaleString("fa")} از{" "}
              {Math.max(
                1,
                Math.ceil(data.total / data.pageSize),
              ).toLocaleString("fa")}
            </span>
            <button
              type="button"
              className="secondary"
              disabled={busy || data.page * data.pageSize >= data.total}
              onClick={() => void preview(data.page + 1)}
            >
              صفحهٔ بعد جلسات
            </button>
          </nav>
          <p className="occurrence-scope">
            جلسه‌های کنارگذاشته‌شده و دارای مانع در این برش ایجاد نمی‌شوند. رزرو
            و انتشار در مرحلهٔ بعد، با بررسی مجدد منابع و نسخه انجام خواهد شد.
          </p>
        </>
      )}
    </section>
  );
}
