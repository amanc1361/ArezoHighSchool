"use client";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Pagination } from "./Pagination";
import {
  api,
  read,
  date,
  clock,
  statuses,
  statusTitle,
  outcomeTitle,
  type Detail,
  type Student,
  type Command,
  type Mark,
} from "./types";
import { RegisterStatus } from "./RegisterStatus";
import { StudentRow } from "./StudentRow";
import styles from "./register.module.css";
export function Register({ center, id }: { center: string; id: string }) {
  const marksForm = useId();
  const summary = useRef<HTMLDivElement>(null);
  const root = api(center) + "/" + encodeURIComponent(id);
  const [data, D] = useState<Detail | null>(null),
    [rows, R] = useState<Student[]>([]),
    [query, Q] = useState(""),
    [applied, A] = useState(""),
    [busy, B] = useState(false),
    [error, X] = useState(""),
    [stale, Stale] = useState(false),
    [notice, N] = useState(""),
    [reason, Reason] = useState(""),
    [outcome, O] = useState<"held" | "not_held">("held"),
    [confirmed, C] = useState(false),
    [action, Action] = useState<"finalize" | "reopen" | null>(null),
    [uncertain, U] = useState(false);
  const changedRows = rows.filter((r, index) => {
    const saved = data?.students.items[index];
    return saved && (r.status !== saved.status || r.note !== saved.note || r.lateMinutes !== saved.lateMinutes);
  });
  const dirty = changedRows.length > 0;
  const [rosterFilter, filterRoster] = useState("");
  const [picked, pick] = useState<number[]>([]);
  const generation = useRef(0),
    pending = useRef<Command | null>(null);
  const errorPanel = useRef<HTMLDivElement>(null),
    rosterHeading = useRef<HTMLHeadingElement>(null);
  async function load(
    q = applied,
    p = data?.students.page || 1,
    ep = data?.events.page || 1,
  ) {
    const n = ++generation.current;
    B(true);
    X("");
    try {
      const d = await read<Detail>(
        root +
          "?" +
          new URLSearchParams({ q, page: String(p), eventsPage: String(ep) }),
      );
      if (n !== generation.current) return;
      Stale(false);
      D(d);
      R(d.students.items);
      pick([]);
      A(q);
      Action(null);
      Reason("");
      C(false);
    } catch (e) {
      if (n === generation.current)
        X(e instanceof Error ? e.message : "خطا در دریافت دفتر");
    } finally {
      if (n === generation.current) B(false);
    }
  }
  useEffect(() => {
    void load("", 1, 1);
    return () => {
      generation.current++;
    };
  }, [root]);
  useEffect(() => {
    if (!dirty && !uncertain) return;
    const unload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    const click = (e: MouseEvent) => {
      if (e.target instanceof Element && e.target.closest("a[href]")) {
        e.preventDefault();
        e.stopPropagation();
        X("پیش از خروج، تغییرات را ذخیره یا از آن‌ها صرف‌نظر کنید.");
      }
    };
    window.addEventListener("beforeunload", unload);
    document.addEventListener("click", click, true);
    return () => {
      window.removeEventListener("beforeunload", unload);
      document.removeEventListener("click", click, true);
    };
  }, [dirty, uncertain]);
  async function send(cmd: Command) {
    if (busy) return;
    pending.current = cmd;
    B(true);
    X("");
    N("");
    U(true);
    try {
      const response = await fetch(root, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(cmd),
      });
      const result = await response.json();
      if (!response.ok) {
        pending.current = null;
        U(false);
        if (response.status === 409) {
          Stale(true);
          requestAnimationFrame(() => errorPanel.current?.focus());
        }
        throw Error(result.message || "ثبت انجام نشد.");
      }
      pending.current = null;
      U(false);
      N("تغییرات دفتر ثبت شد.");
      await load();
      if (cmd.action === "finalize" || cmd.action === "reopen")
        requestAnimationFrame(() => summary.current?.focus());
    } catch (e) {
      X(
        e instanceof TypeError
          ? "پاسخ ثبت دریافت نشد؛ نتیجه را با همان درخواست پیگیری کنید."
          : e instanceof Error
            ? e.message
            : "پاسخ ثبت دریافت نشد؛ نتیجه را با همان درخواست پیگیری کنید.",
      );
    } finally {
      B(false);
    }
  }
  function save() {
    if (!data) return;
    const marks: Mark[] = changedRows
      .map(({ accountId, status, lateMinutes, note }) => ({
        accountId,
        status,
        lateMinutes,
        note,
      }));
    if (!marks.length) {
      N("تغییری برای ذخیره وجود ندارد.");
      return;
    }
    void send({
      requestId: crypto.randomUUID(),
      expectedRevision: data.session.revision,
      action: "save",
      outcome: "",
      reason: "",
      marks,
    });
  }
  function edit(accountId: number, patch: Partial<Mark>) {
    R((old) =>
      old.map((r) => (r.accountId === accountId ? { ...r, ...patch } : r)),
    );
    N("");
  }
  function submitSearch(e: FormEvent) {
    e.preventDefault();
    void load(query, 1, 1);
  }
  const locked = busy || uncertain,
    canEdit = !!data?.session.canRecord && !locked && !stale;
  if (!data)
    return (
      <div className={`attendance-page ${styles.register}`}>
        {error ? (
          <p className="attendance-error" role="alert">
            {error}
          </p>
        ) : (
          <div role="status" className={styles.loading}>
            <progress aria-label="دریافت دفتر جلسه" />
            در حال دریافت دفتر جلسه…
          </div>
        )}
        <button
          type="button"
          disabled={busy}
          onClick={() => void load("", 1, 1)}
        >
          دریافت دوباره
        </button>
      </div>
    );
  const s = data.session;
  const visibleRows = rows.filter((row) => !rosterFilter || row.status === rosterFilter);
  const chosen = new Set(visibleRows.filter((row) => picked.includes(row.accountId)).map((row) => row.accountId));

  const targets = chosen.size ? chosen : new Set(visibleRows.filter((r) => r.status === "unmarked").map((r) => r.accountId));
  const marked = s.marked + rows.reduce((delta, row, i) =>
    delta + Number(row.status !== "unmarked") - Number(data.students.items[i].status !== "unmarked"), 0);
  return (
    <div className={`teacher-register attendance-page ${styles.register}`}>
      <div ref={summary} tabIndex={-1} className={styles.overview}>
        <section className="attendance-overview">
          <p className="attendance-subtitle">{s.title} · {s.classTitle} · {date(s.date)} · <bdi>{clock(s.startMinute)}–{clock(s.endMinute)}</bdi></p>
          <div className="attendance-progress-card" aria-live="polite">
            <div className="attendance-progress-head">
              <strong>{marked.toLocaleString("fa")} از {s.students.toLocaleString("fa")} هنرجو مشخص شده‌اند</strong>
              <span>{Math.max(0, s.students - marked).toLocaleString("fa")} نفر مانده</span>
            </div>
            <progress aria-label="تکمیل حضور" value={marked} max={s.students || 1} />
            <div className="attendance-counts">
              <span className="count-present">حاضر {rows.filter((r) => r.status === "present").length.toLocaleString("fa")}</span>
              <span className="count-absent">غایب {rows.filter((r) => r.status === "absent").length.toLocaleString("fa")}</span>
              <span className="count-late">تأخیر {rows.filter((r) => r.status === "late").length.toLocaleString("fa")}</span>
              <span>{dirty ? "تغییرات ذخیره نشده" : outcomeTitle(s)}</span>
            </div>
          </div>
        </section>
        <details className={styles.sessionInfo} key={s.id + s.revision} open={!!data.notice || undefined}>
          <summary>دبیر مسئول · {s.leadName || (s.teachers.length === 1 ? s.teachers[0] : "تعیین نشده")}</summary>
          <p>{s.teachers.join("، ")}</p>
        <RegisterStatus
          key={s.id + s.revision}
          data={data}
          send={send}
          root={root}
          locked={locked || dirty || stale || !!action}
        />
        </details>
      </div>
      {!s.canRecord && (
        <p className="attendance-hint">
          {s.state === "cancelled"
            ? "جلسه لغو شده و دفتر آن قابل ثبت نیست."
            : s.registerState === "finalized"
              ? "دفتر نهایی است. اصلاح فقط پس از بازگشایی مجاز انجام می‌شود."
              : s.leadName
                ? "این دفتر برای شما فقط خواندنی است."
                : "ثبت هنوز مجاز نیست؛ زمان شروع جلسه و اختیار ثبت را بررسی کنید."}
        </p>
      )}
      {(error || stale) && (
        <div
          ref={errorPanel}
          tabIndex={-1}
          className="attendance-error"
          role="alert"
        >
          <p>
            {error ||
              "نسخهٔ دفتر تغییر کرده است؛ پیش از ادامه نسخهٔ تازه را بازخوانی کنید."}
          </p>
          {stale && (
            <button
              type="button"
              className={styles.recovery}
              disabled={locked}
              onClick={async () => {
                await load();
                requestAnimationFrame(() =>
                  (errorPanel.current || rosterHeading.current)?.focus(),
                );
              }}
            >
              بازخوانی دفتر و کنارگذاشتن تغییرات محلی
            </button>
          )}
        </div>
      )}
      {notice && (
        <p className="attendance-notice" role="status">
          {notice}
        </p>
      )}
      {uncertain && (
        <section className="attendance-warning">
          <p>
            نتیجهٔ درخواست هنوز تأیید نشده است. برای جلوگیری از ثبت تکراری، همان
            درخواست را پیگیری کنید.
          </p>
          <button
            disabled={busy}
            type="button"
            onClick={() => pending.current && void send(pending.current)}
          >
            پیگیری نتیجهٔ ثبت
          </button>
        </section>
      )}
      <section className="attendance-roster" aria-label="فهرست حضور و غیاب">
        <div className="attendance-roster-heading">
          <div>
            <h2 ref={rosterHeading} tabIndex={-1}>
              هنرجویان این جلسه
            </h2>
          </div>
          <span>{data.students.total.toLocaleString("fa")} نتیجه</span>
        </div>
        <div className={styles.tools}>
          <search>
          <form
            className="attendance-search"
            onSubmit={submitSearch}
            aria-label="جست‌وجوی هنرجو"
          >
            <label>
              <input
                aria-label="جست‌وجوی هنرجو"
                type="search"
                name="q"
                value={query}
                maxLength={100}
                disabled={locked || dirty || stale}
                onChange={(e) => Q(e.target.value)}
                placeholder="جست‌وجوی نام هنرجو"
              />
            </label>
            <button className="attendance-search-submit" disabled={locked || dirty || stale}>جست‌وجو</button>
          </form>
          </search>
        <div className="attendance-roster-tools">
          <div className="attendance-filter-chips" role="group" aria-label="وضعیت در این صفحه">
            <button type="button" aria-pressed={rosterFilter === ""} onClick={() => { filterRoster(""); pick([]); }}>همه · {rows.length.toLocaleString("fa")}</button>
            {statuses.map((status) => <button key={status.value} type="button" aria-pressed={rosterFilter === status.value} onClick={() => { filterRoster(status.value); pick([]); }}>{status.title} · {rows.filter((row) => row.status === status.value).length.toLocaleString("fa")}</button>)}
          </div>
          {s.canRecord && (
            <button
              type="button"
              disabled={!canEdit || !targets.size}
              aria-label={chosen.size ? undefined : "ثبت‌نشده‌های همین صفحه به‌عنوان حاضر"}
              onClick={() => {
                R((old) =>
                  old.map((r) => targets.has(r.accountId) ? { ...r, status: "present", lateMinutes: 0 } : r),
                );
                pick([]); N("");
              }}
            >
              {chosen.size ? chosen.size.toLocaleString("fa") + " انتخابی را حاضر کن" : "همهٔ ثبت‌نشده‌ها حاضرند"}
            </button>
          )}
        </div>
        </div>
        <form
          id={marksForm}
          aria-label="ثبت وضعیت هنرجویان"
          onSubmit={(e) => {
            e.preventDefault();
            if (canEdit && dirty) save();
          }}
        >
          <ul className={styles.students} aria-label="هنرجویان جلسه">
            {visibleRows.map((r) => (
              <StudentRow
                key={r.accountId}
                student={r}
                selected={picked.includes(r.accountId)}
                onSelect={(checked) => pick(checked ? [...picked, r.accountId] : picked.filter((id) => id !== r.accountId))}
                number={
                  (data.students.page - 1) * data.students.pageSize + rows.indexOf(r) + 1
                }
                editable={canEdit}
                readOnly={!s.canRecord}
                duration={s.endMinute - s.startMinute}
                onChange={(patch) => edit(r.accountId, patch)}
              />
            ))}
          </ul>
        </form>
        {!visibleRows.length && (
          <p className="attendance-empty">
            هنرجویی با این جست‌وجو و وضعیت در این صفحه پیدا نشد.
          </p>
        )}
        <Pagination
          page={data.students.page}
          total={data.students.total}
          size={data.students.pageSize}
          disabled={locked || dirty || stale}
          label="صفحه‌بندی هنرجویان"
          onChange={(p) => void load(applied, p)}
        />
        {s.canRecord && dirty && (
          <div className="attendance-savebar" role="region" aria-label="ذخیرهٔ تغییرات">
            <div>
              <strong aria-live="polite">{busy ? "در حال ثبت…" : uncertain ? "نیازمند پیگیری" : changedRows.length.toLocaleString("fa") + " تغییر ذخیره‌نشده"}</strong>
            </div>
            <button
              className="attendance-primary"
              type="submit"
              form={marksForm}
              disabled={!dirty || locked || stale}
            >
              ذخیرهٔ موقت
            </button>
            {dirty && (
              <button
                type="button"
                disabled={locked}
                onClick={() => {
                  R(data.students.items);
                  X("");
                }}
              >
                بازگردانی
              </button>
            )}
          </div>
        )}
      </section>
      <section className="attendance-finalization">
        <div>
          <h2>
            {s.registerState === "finalized"
              ? "اصلاح دفتر نهایی"
              : "پایان و نهایی‌سازی جلسه"}
          </h2>
          <p>
            نهایی‌سازی، دفتر را برای ویرایش می‌بندد. بازگشایی و تمام اصلاحات در
            تاریخچه نگهداری می‌شوند.
          </p>
        </div>
        {!action && (
          <>
            {s.canFinalize && (
              <button
                type="button"
                disabled={locked || dirty || stale}
                onClick={() => Action("finalize")}
              >
                بررسی نهایی‌سازی جلسه
              </button>
            )}
            {s.canReopen && (
              <button
                type="button"
                disabled={locked || dirty || stale}
                onClick={() => Action("reopen")}
              >
                بازگشایی برای اصلاح
              </button>
            )}
            {!s.canFinalize && !s.canReopen && (
              <p className="attendance-hint">
                {s.registerState === "finalized"
                  ? "بازگشایی به مجوز مستقل نیاز دارد."
                  : "نهایی‌سازی پس از پایان زمان جلسه و ذخیرهٔ همهٔ وضعیت‌ها ممکن است."}
              </p>
            )}
          </>
        )}
        {action && (
          <form
            className="attendance-action-form"
            onSubmit={(e) => {
              e.preventDefault();
              if (confirmed && !dirty && !stale)
                void send({
                  requestId: crypto.randomUUID(),
                  expectedRevision: s.revision,
                  action,
                  outcome: action === "finalize" ? outcome : "",
                  reason,
                  marks: [],
                });
            }}
          >
            <fieldset disabled={locked || stale}>
              <legend className={styles.legend}>
                {action === "reopen"
                  ? "تأیید بازگشایی دفتر"
                  : "تأیید نهایی‌سازی دفتر"}
              </legend>
              {action === "finalize" && (
                <label>
                  نتیجهٔ اجرای جلسه
                  <select
                    aria-label="نتیجهٔ اجرای جلسه"
                    value={outcome}
                    onChange={(e) => {
                      O(e.target.value as "held" | "not_held");
                      C(false);
                    }}
                  >
                    <option value="held">برگزار شد</option>
                    <option value="not_held">برگزار نشد</option>
                  </select>
                </label>
              )}
              {action === "finalize" && (
                <p className="attendance-hint">
                  {outcome === "held"
                    ? "برای جلسهٔ برگزارشده، وضعیت تمام هنرجویان در همهٔ صفحات باید ثبت شده باشد."
                    : "برای جلسهٔ برگزارنشده، همهٔ وضعیت‌ها باید ثبت‌نشده باشند. جلسهٔ جبرانی خودکار ساخته نمی‌شود."}
                </p>
              )}
              <label>
                دلیل و توضیح عملیات (الزامی)
                <textarea
                  required
                  value={reason}
                  maxLength={1000}
                  onChange={(e) => Reason(e.target.value)}
                />
              </label>
              <label className="attendance-check">
                <input
                  type="checkbox"
                  checked={confirmed}
                  onChange={(e) => C(e.target.checked)}
                />
                نتیجه و اثر این عملیات را تأیید می‌کنم.
              </label>
              <div className="attendance-actions">
                <button
                  className="attendance-primary"
                  disabled={!confirmed || !reason.trim() || dirty || stale}
                >
                  {action === "reopen" ? "بازگشایی دفتر" : "نهایی‌سازی دفتر"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    Action(null);
                    C(false);
                    Reason("");
                  }}
                >
                  انصراف
                </button>
              </div>
            </fieldset>
          </form>
        )}
      </section>
      <details className={`attendance-history ${styles.history}`}>
        <summary>
          سابقهٔ دفتر{" "}
          <span>{data.events.total.toLocaleString("fa")} رویداد</span>
        </summary>
        {!data.events.items.length && <p>هنوز تغییری ثبت نشده است.</p>}
        {data.events.items.map((event) => (
          <article key={event.id}>
            <header>
              <strong>
                {event.action === "save"
                  ? "ثبت حضور و غیاب"
                  : event.action === "finalize"
                    ? "نهایی‌سازی"
                    : event.action === "assign"
                      ? "تعیین دبیر مسئول"
                      : "بازگشایی"}{" "}
                · {event.actor}
              </strong>
              <span>نسخهٔ {event.revision.toLocaleString("fa")}</span>
            </header>
            <time>
              {new Date(event.createdAt).toLocaleString("fa-IR", { timeZone: s.timezone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false })}
            </time>
            {event.reason && <p>{event.reason}</p>}
            {event.changes.length > 0 && (
              <details>
                <summary>
                  {event.changes.length.toLocaleString("fa")} تغییر در حضور و
                  غیاب
                </summary>
                {event.changes.map((change) => (
                  <div
                    className="attendance-change"
                    key={change.after.accountId}
                  >
                    <strong>{change.name}</strong>
                    <p>
                      {statusTitle(change.before.status)} ←{" "}
                      {statusTitle(change.after.status)}
                      {change.after.status === "late"
                        ? ` · ${change.after.lateMinutes.toLocaleString("fa")} دقیقه`
                        : ""}
                    </p>
                    {change.before.note !== change.after.note && (
                      <>
                        <p>
                          یادداشت قبلی: {change.before.note || "بدون یادداشت"}
                        </p>
                        <p>
                          یادداشت جدید: {change.after.note || "بدون یادداشت"}
                        </p>
                      </>
                    )}
                  </div>
                ))}
              </details>
            )}
          </article>
        ))}
        <Pagination
          page={data.events.page}
          total={data.events.total}
          size={data.events.pageSize}
          disabled={locked || dirty || stale}
          label="صفحه‌بندی سابقه"
          onChange={(p) => void load(applied, data.students.page, p)}
        />
      </details>
    </div>
  );
}
