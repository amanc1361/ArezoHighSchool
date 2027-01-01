"use client";
import "../printing/printing.css";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { PersianDateField } from "../../components/forms/PersianDateField";
import { persian, todayGregorian } from "../../lib/persian-date";
import { api, json } from "../notifications/types";
import type { components } from "../identity/schema";
import { PrintBrandLogo, PrintWatermark } from "../printing/PrintBrand";
import { PrintButton } from "../printing/PrintButton";
import "./exam-schedule.css";

type Item = components["schemas"]["ExamScheduleItem"];
type Workspace = components["schemas"]["ExamScheduleWorkspace"];
type Term = Item["term"];

const terms: { code: Term; title: string }[] = [
  { code: "first", title: "نوبت اول" },
  { code: "second", title: "نوبت دوم" },
  { code: "shahrivar", title: "شهریور" },
];
const termTitle = (term: Term) => terms.find((t) => t.code === term)?.title ?? term;
const fa = (value: string | number) =>
  String(value).replace(/[0-9]/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[Number(d)]);
const faDate = (date: string) => fa(persian(date));
const weekday = (date: string) =>
  new Intl.DateTimeFormat("fa-IR", { weekday: "long", timeZone: "UTC" }).format(
    new Date(date + "T12:00:00Z"),
  );
const clock = (minute: number) =>
  fa(
    String(Math.floor(minute / 60)).padStart(2, "0") +
      ":" +
      String(minute % 60).padStart(2, "0"),
  );
const toMinute = (time: string) => {
  const [h, m] = time.split(":").map(Number);
  return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : NaN;
};
const toTime = (minute: number) =>
  String(Math.floor(minute / 60)).padStart(2, "0") +
  ":" +
  String(minute % 60).padStart(2, "0");

type Draft = {
  id: string;
  term: Term;
  subject: string;
  classLabel: string;
  examDate: string;
  time: string;
  duration: string;
  room: string;
  note: string;
};
const emptyDraft = (term: Term): Draft => ({
  id: "",
  term,
  subject: "",
  classLabel: "",
  examDate: todayGregorian(),
  time: "08:00",
  duration: "90",
  room: "",
  note: "",
});

export function ExamSchedule({ center }: { center: string }) {
  const root = "/api/centers/" + encodeURIComponent(center) + "/exam-schedules";
  const [data, setData] = useState<Workspace | null>(null);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [termFilter, setTermFilter] = useState<"all" | Term>("all");
  const [classFilter, setClassFilter] = useState("");
  const [query, setQuery] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [showPrint, setShowPrint] = useState(false);
  const [printTerm, setPrintTerm] = useState<Term>("first");
  const [printClass, setPrintClass] = useState("");
  const [county, setCounty] = useState("");

  async function load(signal?: AbortSignal) {
    const next = await api<Workspace>(root, { signal });
    setData(next);
    return next;
  }
  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal).catch((e) => {
      if (!controller.signal.aborted) setError(e.message);
    });
    fetch(`/api/sites/${encodeURIComponent(center)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.content?.county) setCounty((v) => v || d.content.county);
      })
      .catch(() => {});
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [root]);

  const items = useMemo(() => data?.items ?? [], [data]);
  const classLabels = useMemo(
    () =>
      [...new Set([...(data?.classes ?? []), ...items.map((i) => i.classLabel)])].sort(
        (a, b) => a.localeCompare(b, "fa"),
      ),
    [data, items],
  );
  const visible = items.filter(
    (i) =>
      (termFilter === "all" || i.term === termFilter) &&
      (!classFilter || i.classLabel === classFilter) &&
      (!query.trim() ||
        (i.subject + " " + i.classLabel + " " + i.room).includes(query.trim())),
  );
  const printItems = items.filter(
    (i) => i.term === printTerm && (!printClass || i.classLabel === printClass),
  );

  function openPrint() {
    if (termFilter !== "all") setPrintTerm(termFilter);
    if (classFilter) setPrintClass(classFilter);
    setShowPrint(true);
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!draft || busy) return;
    const startMinute = toMinute(draft.time);
    const duration = Number(draft.duration);
    if (
      !draft.subject.trim() ||
      !draft.classLabel.trim() ||
      !draft.examDate ||
      !Number.isFinite(startMinute) ||
      !Number.isInteger(duration) ||
      duration < 1 ||
      startMinute + duration > 1440
    ) {
      setError("درس، کلاس، تاریخ، ساعت شروع و مدت معتبر را کامل کنید.");
      return;
    }
    setBusy(true);
    setError("");
    setStatus("");
    const body = {
      term: draft.term,
      subject: draft.subject.trim(),
      classLabel: draft.classLabel.trim(),
      examDate: draft.examDate,
      startMinute,
      duration,
      room: draft.room.trim(),
      note: draft.note.trim(),
    };
    try {
      if (draft.id) await api(root + "/" + draft.id, json("PUT", body));
      else await api(root, json("POST", body));
      await load();
      setStatus(draft.id ? "برنامهٔ امتحان ویرایش شد." : "امتحان به برنامه اضافه شد.");
      setDraft(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "ذخیره انجام نشد.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(item: Item) {
    if (busy || !confirm(`امتحان «${item.subject}» (${item.classLabel}) از برنامه حذف شود؟`))
      return;
    setBusy(true);
    setError("");
    setStatus("");
    try {
      await api(root + "/" + item.id, { method: "DELETE" });
      await load();
      setStatus("ردیف برنامه حذف شد.");
      if (draft?.id === item.id) setDraft(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "حذف انجام نشد.");
    } finally {
      setBusy(false);
    }
  }

  const set = (patch: Partial<Draft>) => setDraft((v) => (v ? { ...v, ...patch } : v));

  return (
    <section className="exam-schedule">
      <header className="es-heading">
        <div>
          <h1>برنامهٔ امتحانات</h1>
          <p>برنامهٔ نوبت اول، نوبت دوم و شهریور؛ برای چاپ رسمی هر کلاس یا کل مدرسه.</p>
        </div>
        <div className="es-actions">
          {data?.manager && (
            <button
              type="button"
              className="es-primary"
              onClick={() =>
                setDraft(emptyDraft(termFilter === "all" ? "first" : termFilter))
              }
            >
              افزودن امتحان
            </button>
          )}
          <button type="button" className="es-secondary" onClick={openPrint}>
            پیش‌نمایش چاپ
          </button>
        </div>
      </header>

      {error && (
        <p className="es-alert" role="alert">
          {error}
        </p>
      )}
      {status && (
        <p className="es-status" role="status">
          {status}
        </p>
      )}

      <nav className="es-tabs" aria-label="نوبت امتحان">
        <button
          type="button"
          aria-pressed={termFilter === "all"}
          onClick={() => setTermFilter("all")}
        >
          همهٔ نوبت‌ها
        </button>
        {terms.map((t) => (
          <button
            key={t.code}
            type="button"
            aria-pressed={termFilter === t.code}
            onClick={() => setTermFilter(t.code)}
          >
            {t.title}
            <span>{fa(items.filter((i) => i.term === t.code).length)}</span>
          </button>
        ))}
      </nav>

      <div className="es-tools">
        <label>
          <span>کلاس / پایه</span>
          <select value={classFilter} onChange={(e) => setClassFilter(e.target.value)}>
            <option value="">همهٔ کلاس‌ها</option>
            {classLabels.map((label) => (
              <option key={label} value={label}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="es-search">
          <span>جست‌وجو</span>
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="نام درس، کلاس یا محل برگزاری"
          />
        </label>
      </div>

      {draft && data?.manager && (
        <form className="es-form" onSubmit={save}>
          <h2>{draft.id ? "ویرایش امتحان" : "افزودن امتحان"}</h2>
          <div className="es-grid">
            <label>
              <span>نوبت</span>
              <select
                value={draft.term}
                onChange={(e) => set({ term: e.target.value as Term })}
              >
                {terms.map((t) => (
                  <option key={t.code} value={t.code}>
                    {t.title}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>نام درس</span>
              <input
                required
                value={draft.subject}
                onChange={(e) => set({ subject: e.target.value })}
                placeholder="مثلاً ریاضی ۱"
              />
            </label>
            <label>
              <span>کلاس / پایه</span>
              <input
                required
                list="exam-schedule-classes"
                value={draft.classLabel}
                onChange={(e) => set({ classLabel: e.target.value })}
                placeholder="مثلاً دهم شبکه ۱"
              />
              <datalist id="exam-schedule-classes">
                {classLabels.map((label) => (
                  <option key={label} value={label} />
                ))}
              </datalist>
            </label>
            {data.classes.length > 0 && (
              <label>
                <span>انتخاب از کلاس‌های موجود</span>
                <select
                  value={data.classes.includes(draft.classLabel) ? draft.classLabel : ""}
                  onChange={(e) => e.target.value && set({ classLabel: e.target.value })}
                >
                  <option value="">انتخاب کنید…</option>
                  {data.classes.map((label) => (
                    <option key={label} value={label}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <PersianDateField
              label="تاریخ امتحان"
              visibleLabel="تاریخ امتحان"
              value={draft.examDate}
              onChange={(examDate) => set({ examDate })}
            />
            <label>
              <span>ساعت شروع</span>
              <input
                required
                type="time"
                value={draft.time}
                onChange={(e) => set({ time: e.target.value })}
              />
            </label>
            <label>
              <span>مدت (دقیقه)</span>
              <input
                required
                type="number"
                min={1}
                max={600}
                inputMode="numeric"
                value={draft.duration}
                onChange={(e) => set({ duration: e.target.value })}
              />
            </label>
            <label>
              <span>محل برگزاری</span>
              <input
                value={draft.room}
                onChange={(e) => set({ room: e.target.value })}
                placeholder="مثلاً سالن امتحانات"
              />
            </label>
            <label className="es-wide">
              <span>توضیح</span>
              <textarea
                rows={2}
                value={draft.note}
                onChange={(e) => set({ note: e.target.value })}
                placeholder="توضیح اختیاری برای چاپ برنامه"
              />
            </label>
          </div>
          <div className="es-actions">
            <button type="submit" className="es-primary" disabled={busy}>
              {busy ? "در حال ذخیره…" : "ذخیره"}
            </button>
            <button
              type="button"
              className="es-secondary"
              disabled={busy}
              onClick={() => setDraft(null)}
            >
              انصراف
            </button>
          </div>
        </form>
      )}

      {!data && !error ? (
        <p className="es-empty">در حال دریافت برنامهٔ امتحانات…</p>
      ) : visible.length === 0 ? (
        <div className="es-empty">
          <p>
            {items.length
              ? "با این فیلترها امتحانی نیست."
              : "هنوز امتحانی در برنامه ثبت نشده است."}
          </p>
          {data?.manager && !items.length && (
            <button
              type="button"
              className="es-primary"
              onClick={() => setDraft(emptyDraft("first"))}
            >
              افزودن نخستین امتحان
            </button>
          )}
        </div>
      ) : (
        <div className="es-list">
          {visible.map((item) => (
            <article className="es-row" key={item.id}>
              <div className="es-date">
                <strong>{weekday(item.examDate)}</strong>
                <span>{faDate(item.examDate)}</span>
                <small>{termTitle(item.term)}</small>
              </div>
              <div className="es-main">
                <strong>{item.subject}</strong>
                <span>{item.classLabel}</span>
                {item.note && <small>{item.note}</small>}
              </div>
              <div className="es-meta">
                <span>
                  ساعت {clock(item.startMinute)} تا {clock(item.startMinute + item.duration)}
                </span>
                <span>{fa(item.duration)} دقیقه</span>
                {item.room && <span>{item.room}</span>}
              </div>
              {data?.manager && (
                <div className="es-row-actions">
                  <button
                    type="button"
                    className="es-secondary"
                    disabled={busy}
                    onClick={() =>
                      setDraft({
                        id: item.id,
                        term: item.term,
                        subject: item.subject,
                        classLabel: item.classLabel,
                        examDate: item.examDate,
                        time: toTime(item.startMinute),
                        duration: String(item.duration),
                        room: item.room,
                        note: item.note,
                      })
                    }
                  >
                    ویرایش
                  </button>
                  <button
                    type="button"
                    className="es-danger"
                    disabled={busy}
                    onClick={() => void remove(item)}
                  >
                    حذف
                  </button>
                </div>
              )}
            </article>
          ))}
        </div>
      )}

      {showPrint && (
        <section className="es-print" aria-label="چاپ برنامهٔ امتحانات">
          <div className="es-print-tools" data-no-print>
            <label>
              <span>نوبت چاپ</span>
              <select
                value={printTerm}
                onChange={(e) => setPrintTerm(e.target.value as Term)}
              >
                {terms.map((t) => (
                  <option key={t.code} value={t.code}>
                    {t.title}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>دامنهٔ چاپ</span>
              <select value={printClass} onChange={(e) => setPrintClass(e.target.value)}>
                <option value="">کل مدرسه</option>
                {classLabels.map((label) => (
                  <option key={label} value={label}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>نام شهرستان</span>
              <input
                value={county}
                onChange={(e) => setCounty(e.target.value)}
                placeholder="از تنظیمات سایت خوانده می‌شود"
              />
            </label>
            <PrintButton label="چاپ برنامه / ذخیرهٔ PDF" disabled={!printItems.length} />
            <button type="button" className="es-secondary" onClick={() => setShowPrint(false)}>
              بستن پیش‌نمایش
            </button>
          </div>

          <article className="es-sheet print-doc" data-print-document>
            <PrintWatermark />
            <header className="es-sheet-header">
              <div className="es-sheet-side">
                <p>
                  <span>نوبت:</span>
                  <b>{termTitle(printTerm)}</b>
                </p>
                <p>
                  <span>کلاس / پایه:</span>
                  <b>{printClass || "کل مدرسه"}</b>
                </p>
              </div>
              <div className="es-sheet-center">
                <PrintBrandLogo />
                <p className="es-org">آموزش و پرورش شهرستان {county || "…………"}</p>
                <p className="es-school">{data?.centerTitle || "هنرستان آرزو"}</p>
                <h2>
                  برنامهٔ امتحانات {termTitle(printTerm)}
                  {printClass ? ` · ${printClass}` : ""}
                </h2>
              </div>
              <div className="es-sheet-side">
                <p>
                  <span>تعداد امتحان:</span>
                  <b>{fa(printItems.length)}</b>
                </p>
                <p>
                  <span>تاریخ صدور:</span>
                  <b>{faDate(todayGregorian())}</b>
                </p>
              </div>
            </header>
            {printItems.length ? (
              <table className="es-table">
                <thead>
                  <tr>
                    <th>ردیف</th>
                    <th className="es-nowrap">روز و تاریخ</th>
                    <th>درس</th>
                    {!printClass && <th>کلاس / پایه</th>}
                    <th className="es-nowrap">ساعت شروع</th>
                    <th className="es-nowrap">مدت</th>
                    <th className="es-nowrap">ساعت پایان</th>
                    <th>محل برگزاری</th>
                    <th>توضیح</th>
                  </tr>
                </thead>
                <tbody>
                  {printItems.map((item, index) => (
                    <tr key={item.id}>
                      <td>{fa(index + 1)}</td>
                      <td className="es-nowrap">
                        {weekday(item.examDate)}
                        <br />
                        {faDate(item.examDate)}
                      </td>
                      <td>
                        <b>{item.subject}</b>
                      </td>
                      {!printClass && <td>{item.classLabel}</td>}
                      <td className="es-nowrap">{clock(item.startMinute)}</td>
                      <td className="es-nowrap">{fa(item.duration)} دقیقه</td>
                      <td className="es-nowrap">{clock(item.startMinute + item.duration)}</td>
                      <td>{item.room || "—"}</td>
                      <td>{item.note || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="es-sheet-empty">برای این نوبت و دامنه امتحانی ثبت نشده است.</p>
            )}
            <footer className="es-sheet-footer">
              <span>مدیر {data?.centerTitle || "هنرستان آرزو"}</span>
              <i />
            </footer>
          </article>
        </section>
      )}
    </section>
  );
}
