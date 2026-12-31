"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { PersianDateField } from "../../components/forms/PersianDateField";
import { AsyncRecordPicker } from "../../components/forms/AsyncRecordPicker";
import { Pagination } from "../attendance/Pagination";
import { ConstraintReport } from "./ConstraintReport";
import {
  actionTitles,
  date,
  clock,
  type Detail,
  type Input,
  type Command,
  type Report,
  type Change,
} from "./types";
export function Editor({ center, id }: { center: string; id: string }) {
  const api = `/api/centers/${encodeURIComponent(center)}/session-changes/${encodeURIComponent(id)}`,
    root = `/workspace/${encodeURIComponent(center)}/calendar/`;
  const [detail, D] = useState<Detail | null>(null),
    [action, A] = useState<Input["action"]>("reschedule"),
    [day, Day] = useState(""),
    [start, S] = useState(""),
    [space, Space] = useState(""),
    [spaceTitle, T] = useState(""),
    [report, R] = useState<Report | null>(null),
    [reason, Reason] = useState(""),
    [confirmed, C] = useState(false),
    [busy, B] = useState(false),
    [error, X] = useState(""),
    [result, Result] = useState<Change | null>(null),
    [uncertain, U] = useState(false);
  const generation = useRef(0),
    pending = useRef<Command | null>(null);
  async function request<T>(url: string, body?: unknown): Promise<T> {
    const r = await fetch(
      url,
      body
        ? {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          }
        : { cache: "no-store" },
    );
    const d = await r.json();
    if (!r.ok) throw Error(d.message || "عملیات جلسه انجام نشد.");
    return d;
  }
  async function load(page = 1, initialize = false) {
    const n = ++generation.current;
    B(true);
    X("");
    try {
      const d = await request<Detail>(api + "?page=" + page);
      if (n !== generation.current) return;
      D(d);
      R(null);
      C(false);
      if (initialize) {
        Day(d.source.date < d.source.today ? d.source.today : d.source.date);
        A(
          d.source.canReschedule
            ? "reschedule"
            : d.source.canCancel
              ? "cancel"
              : "makeup",
        );
        S(clock(d.source.startMinute));
        Space(d.source.spaceId);
        T(d.source.snapshot.spaceTitle);
      }
      if (d.source.canMakeup && !d.source.canReschedule) A("makeup");
    } catch (e) {
      X(e instanceof Error ? e.message : "دریافت جلسه ممکن نشد.");
    } finally {
      B(false);
    }
  }
  useEffect(() => {
    D(null);
    Result(null);
    R(null);
    Reason("");
    void load(1, true);
    return () => {
      generation.current++;
    };
  }, [api]);
  useEffect(() => {
    if (!uncertain) return;
    const unload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    const click = (e: MouseEvent) => {
      if (e.target instanceof Element && e.target.closest("a[href]")) {
        e.preventDefault();
        e.stopPropagation();
        X("ابتدا نتیجهٔ درخواست را پیگیری کنید.");
      }
    };
    window.addEventListener("beforeunload", unload);
    document.addEventListener("click", click, true);
    return () => {
      window.removeEventListener("beforeunload", unload);
      document.removeEventListener("click", click, true);
    };
  }, [uncertain]);
  function edit() {
    R(null);
    C(false);
    X("");
    generation.current++;
  }
  function input(): Input {
    const [hour, minute] = start.split(":").map(Number);
    return {
      action,
      expectedState: detail!.source.state as Input["expectedState"],
      attendanceRevision: detail!.source.attendanceRevision,
      date: action === "cancel" ? "" : day,
      startMinute: action === "cancel" ? 0 : hour * 60 + minute,
      spaceId: action === "cancel" ? "" : space,
    };
  }
  async function check() {
    if (!detail || busy) return;
    const n = ++generation.current;
    B(true);
    X("");
    R(null);
    C(false);
    try {
      const r = await request<Report>(api + "/check", input());
      if (n === generation.current) R(r);
    } catch (e) {
      if (n === generation.current)
        X(e instanceof Error ? e.message : "بررسی ممکن نشد.");
    } finally {
      if (n === generation.current) B(false);
    }
  }
  async function apply(cmd: Command) {
    if (busy) return;
    B(true);
    X("");
    pending.current = cmd;
    U(true);
    try {
      const response = await fetch(api, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(cmd),
      });
      const d = await response.json();
      if (!response.ok) {
        pending.current = null;
        U(false);
        R(null);
        C(false);
        throw Error(d.message || "ثبت انجام نشد؛ دوباره بررسی کنید.");
      }
      pending.current = null;
      U(false);
      Result(d);
      Reason("");
      await load();
    } catch (e) {
      X(
        e instanceof Error
          ? e.message
          : "پاسخ ثبت دریافت نشد؛ همان درخواست را پیگیری کنید.",
      );
    } finally {
      B(false);
    }
  }
  if (!detail)
    return (
      <section className="session-change-page">
        {error ? (
          <p role="alert" className="change-error">
            {error}
          </p>
        ) : (
          <p>در حال دریافت جلسه…</p>
        )}
        <button
          disabled={busy}
          className="change-refresh"
          onClick={() => void load()}
        >
          دریافت دوباره
        </button>
      </section>
    );
  const s = detail.source,
    canAct = s.canCancel || s.canReschedule || s.canMakeup;
  const end = (() => {
    const [h, m] = start.split(":").map(Number);
    return h * 60 + m + s.endMinute - s.startMinute;
  })();
  return (
    <div className="session-change-page">
      <section className="change-source">
        <div>
          <span className="change-eyebrow">جلسهٔ اصلی</span>
          <h2>{s.snapshot.offeringTitle}</h2>
          <p>
            {s.snapshot.classTitle} · {s.snapshot.instructorTitles.join("، ")}
          </p>
          <p>
            {date(s.date)} ·{" "}
            <bdi>
              {clock(s.startMinute)}–{clock(s.endMinute)}
            </bdi>{" "}
            · {s.snapshot.spaceTitle}
          </p>
        </div>
        <div className="change-source-state">
          <strong>
            {s.state === "cancelled"
              ? "لغوشده"
              : s.outcome === "not_held"
                ? "برگزار نشده"
                : s.attendanceState === "finalized" && s.outcome === "held"
                  ? "برگزارشده"
                  : "قطعی"}
          </strong>
          <span>{s.teachingMinutes.toLocaleString("fa")} دقیقه تدریس</span>
          <Link href={root + "publications/" + s.publicationId}>
            نسخهٔ منتشرشده ←
          </Link>
        </div>
      </section>
      <p className="change-hint">
        درس، کلاس، دبیران، مدت تدریس و هنرجویان این جلسه ثابت می‌مانند. زمان و
        فضای جدید دوباره بررسی می‌شوند؛ ثبت‌نام هنرجویان باید در تاریخ جدید
        معتبر باشد.
      </p>
      <button
        type="button"
        disabled={busy || uncertain}
        className="change-refresh"
        onClick={() => void load()}
      >
        بازخوانی وضعیت جلسه
      </button>
      {error && (
        <p className="change-error" role="alert">
          {error}
        </p>
      )}
      {result && (
        <section className="change-success" role="status">
          <strong>{actionTitles[result.action]} ثبت شد.</strong>
          {result.replacementId && (
            <div className="change-actions">
              <Link href={root + "changes/" + result.replacementId}>
                بازکردن جلسهٔ جدید ←
              </Link>
              <Link href={root + "publications/" + result.publicationId}>
                مشاهده و چاپ نسخهٔ جدید ←
              </Link>
            </div>
          )}
        </section>
      )}
      {uncertain && (
        <section className="change-hint">
          <p>
            نتیجهٔ ثبت تأیید نشده است. برای جلوگیری از تکرار، همان درخواست را
            پیگیری کنید.
          </p>
          <button
            disabled={busy}
            onClick={() => pending.current && void apply(pending.current)}
          >
            پیگیری نتیجهٔ ثبت
          </button>
        </section>
      )}
      {(s.parentId || s.replacementId) && (
        <section className="change-links">
          {s.parentId && (
            <Link href={root + "changes/" + s.parentId}>
              جلسهٔ قبلی در این زنجیره ←
            </Link>
          )}
          {s.replacementId && (
            <>
              <p>
                این جلسه قبلاً جایگزین یا جبرانی دارد. تغییر بعدی را از جلسهٔ جدید
                انجام دهید.
              </p>
              <Link href={root + "changes/" + s.replacementId}>
                آخرین پیوند جلسه ←
              </Link>
            </>
          )}
        </section>
      )}
      {canAct && (
        <section className="change-form-card">
          <header>
            <h2>برنامه‌ریزی تغییر جلسه</h2>
            <p>
              لغو فقط برای جلسهٔ آینده است. جبرانی برای جلسهٔ لغوشده یا دفتر نهایی
              «برگزار نشد» ثبت می‌شود.
            </p>
          </header>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void check();
            }}
          >
            <fieldset disabled={busy || uncertain}>
              <div
                className="change-action-choices"
                role="group"
                aria-label="نوع تغییر جلسه"
              >
                {(["reschedule", "cancel", "makeup"] as const)
                  .filter((v) =>
                    v === "cancel"
                      ? s.canCancel
                      : v === "reschedule"
                        ? s.canReschedule
                        : s.canMakeup,
                  )
                  .map((v) => (
                    <label key={v} className={action === v ? "selected" : ""}>
                      <input
                        type="radio"
                        name="session-change-action"
                        value={v}
                        checked={action === v}
                        onChange={() => {
                          A(v);
                          edit();
                        }}
                      />
                      <span>{actionTitles[v]}</span>
                    </label>
                  ))}
              </div>
              {action !== "cancel" ? (
                <>
                  <div className="change-fields">
                    <PersianDateField
                      label="تاریخ جدید جلسه"
                      value={day}
                      min={s.today}
                      onChange={(v) => {
                        Day(v);
                        edit();
                      }}
                    />
                    <label>
                      ساعت آغاز جدید
                      <input
                        type="time"
                        required
                        value={start}
                        onChange={(e) => {
                          S(e.target.value);
                          edit();
                        }}
                      />
                    </label>
                    <div className="change-end">
                      <span>پایان محاسبه‌شده</span>
                      <strong>
                        <bdi>
                          {Number.isFinite(end) && end <= 1440
                            ? clock(end)
                            : "ساعت را بررسی کنید"}
                        </bdi>
                      </strong>
                    </div>
                  </div>
                  <AsyncRecordPicker
                    label="فضای جلسهٔ جدید"
                    endpoint={api + "/spaces"}
                    value={space}
                    selectedTitle={spaceTitle}
                    disabled={busy || uncertain}
                    onChange={(v) => {
                      Space(v.id);
                      T(v.title);
                      edit();
                    }}
                  />
                  <p className="change-hint">
                    بازهٔ اشغال شامل استراحت میانی جلسهٔ اصلی است؛ دقیقهٔ تدریس
                    تغییر نمی‌کند.
                  </p>
                </>
              ) : (
                <p className="change-hint">
                  لغو، رزرو همین جلسه را آزاد می‌کند. سایر جلسات نسخه و سوابق
                  قبلی تغییر نمی‌کنند.
                </p>
              )}
              <button className="change-primary" disabled={busy || uncertain}>
                {busy ? "در حال بررسی…" : "بررسی تغییر جلسه"}
              </button>
            </fieldset>
          </form>
          {report && <ConstraintReport report={report} />}
          {report?.feasible && (
            <form
              className="change-confirm"
              onSubmit={(e) => {
                e.preventDefault();
                if (confirmed)
                  void apply({
                    ...input(),
                    requestId: crypto.randomUUID(),
                    reason,
                  });
              }}
            >
              <fieldset disabled={busy || uncertain}>
                <label>
                  دلیل تغییر جلسه
                  <textarea
                    required
                    maxLength={1000}
                    value={reason}
                    onChange={(e) => Reason(e.target.value)}
                  />
                </label>
                <label className="change-checkbox">
                  <input
                    type="checkbox"
                    checked={confirmed}
                    onChange={(e) => C(e.target.checked)}
                  />
                  تغییر همین جلسه و اثر آن بر رزروها را تأیید می‌کنم.
                </label>
                <div className="change-actions">
                  <button
                    className="change-primary"
                    disabled={!confirmed || !reason.trim() || busy || uncertain}
                  >
                    ثبت قطعی {actionTitles[action]}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      R(null);
                      C(false);
                    }}
                  >
                    انصراف از تأیید
                  </button>
                </div>
              </fieldset>
            </form>
          )}
        </section>
      )}
      {!canAct && !s.replacementId && (
        <p className="change-hint">
          {s.canManage
            ? "وضعیت فعلی برای تغییر مجاز نیست. جلسهٔ شروع‌شده جابه‌جا نمی‌شود؛ برای جبرانی، دفتر آن باید با نتیجهٔ برگزارنشده نهایی باشد."
            : "شما اختیار مشاهدهٔ سابقه دارید؛ ثبت تغییر به مجوز مستقل نیاز دارد."}
        </p>
      )}
      <section className="change-history">
        <h2>سابقه و پیوند جلسات</h2>
        {!detail.events.items.length && (
          <p>تغییری برای این جلسه ثبت نشده است.</p>
        )}
        {detail.events.items.map((event) => (
          <article key={event.id}>
            <header>
              <strong>{actionTitles[event.action]}</strong>
              <span>{event.actor}</span>
            </header>
            <p>{event.reason}</p>
            <time>
              {new Date(event.createdAt).toLocaleString("fa-IR", { timeZone: s.timezone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false })}
            </time>
            {event.replacementId && (
              <Link href={root + "changes/" + event.replacementId}>
                جلسهٔ مرتبط ←
              </Link>
            )}
          </article>
        ))}
        <Pagination
          page={detail.events.page}
          total={detail.events.total}
          size={detail.events.pageSize}
          disabled={busy || uncertain}
          label="صفحه‌بندی سابقهٔ تغییر جلسه"
          onChange={(p) => void load(p)}
        />
      </section>
    </div>
  );
}
