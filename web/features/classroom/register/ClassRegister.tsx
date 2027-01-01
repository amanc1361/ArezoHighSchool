"use client";

import Link from "next/link";
import { memo, type ClipboardEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { normalizeSearch } from "../../workspace/search";
import { useUnsavedChanges } from "../useUnsavedChanges";
import { root, base, number, score, date, clock, type Course } from "../types";
import { api, statuses, statusTitle, outcomeTitle, type Student } from "../../attendance/types";
import { AttendanceControl } from "./AttendanceControl";
import { registerColumns, original, sameEdit, key, type Mode, type Column, type Edit, type Learner, type Batch } from "./model";
import styles from "./register.module.css";

type Request = { url: string; body: unknown; edits: Edit[]; release?: boolean };
function savedParam(name: string) { return typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get(name); }
function remember(name: string, value: string) { const url = new URL(window.location.href); url.searchParams.set(name, value); window.history.replaceState(null, "", url); }
function problem(edit: Edit, column: Column) {
  if (column.attendance) {
    const n = number(edit.value);
    return edit.status === "late" && (!edit.value.trim() || !Number.isInteger(n) || n < 1 || n > column.attendance.endMinute - column.attendance.startMinute) ? "دقایق تأخیر را متناسب با مدت جلسه وارد کنید." : "";
  }
  const n = number(edit.value);
  if (edit.status === "exempt") return "";
  if (!edit.value.trim() || !Number.isFinite(n) || n < 0 || n * 100 > column.activity!.maxScore || Math.abs(n * 100 - Math.round(n * 100)) > 1e-6) return "نمره را از صفر تا " + score(column.activity!.maxScore) + " با حداکثر دو رقم اعشار وارد کنید.";
  const person = column.people.find((p) => p.accountId === edit.account) as Learner;
  return column.activity!.kind === "assignment" && !person.submissionVersion ? "بدون تحویل؛ فقط معافیت قابل ثبت است." : "";
}

export function ClassRegister({ center, course, initialMode = "attendance", initialActivity, onStateChange }: {
  center: string; course: Course; initialMode?: Mode; initialActivity?: string; onStateChange?: (blocked: boolean) => void;
}) {
  const [mode, setMode] = useState<Mode>(() => savedParam("registerMode") === "grades" ? "grades" : initialMode), [page, setPage] = useState(1), [offset, setOffset] = useState(0);
  const [columns, setColumns] = useState<Column[]>([]), [meta, setMeta] = useState({ total: 0, size: 20, available: 0 });
  const [selected, select] = useState(() => savedParam("registerSelected") ?? ""), [layout, setLayout] = useState<"auto" | "ledger" | "day">("auto"), [compact, setCompact] = useState(false);
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const media = matchMedia("(min-width: 1200px)");
    const update = () => setWide(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  const display = layout === "auto" ? (wide ? "ledger" : "day") : layout;
  const [focusActivity] = useState(() => initialActivity ?? savedParam("activity") ?? undefined);
  const [query, setQuery] = useState(""), [edits, setEdits] = useState<Record<string, Edit>>({}), [reason, setReason] = useState("");
  const [loading, setLoading] = useState(true), [saving, setSaving] = useState(false), [error, setError] = useState(""), [notice, setNotice] = useState("");
  const [refresh, reload] = useState(0), [uncertain, setUncertain] = useState(false), [conflict, setConflict] = useState(false);
  const [publishing, setPublishing] = useState(false), [confirmed, confirm] = useState(false);
  const pending = useRef<Request[]>([]), inflight = useRef(false), table = useRef<HTMLDivElement>(null);
  const dirty = Object.keys(edits).length > 0, blocked = dirty || saving || uncertain || publishing || !!reason.trim();
  useUnsavedChanges(blocked, setError);
  useEffect(() => onStateChange?.(blocked), [blocked, onStateChange]);
  useEffect(() => { if (!dirty && !publishing && !saving && !uncertain) setReason(""); }, [dirty, publishing, saving, uncertain]);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError(""); setColumns([]);
    void registerColumns(center, course.id, mode, page, offset, controller.signal, focusActivity).then((result) => {
      if (controller.signal.aborted) return;
      setColumns(result.columns); setMeta(result);
      select((old) => result.columns.some((c) => c.id === old) ? old : result.columns.find((c) => c.id === focusActivity)?.id ?? result.columns.find((c) => c.date === course.today)?.id ?? result.columns.at(-1)?.id ?? "");
      setConflict(false);
    }).catch((e) => { if (!controller.signal.aborted) setError(e instanceof Error ? e.message : "دریافت دفتر انجام نشد."); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [center, course.id, course.today, focusActivity, mode, page, offset, refresh]);
  useEffect(() => { remember("registerMode", mode); if (selected) remember("registerSelected", selected); }, [mode, selected]);

  const people = useMemo(() => {
    const items = new Map<number, string>();
    for (const column of columns) for (const person of column.people) items.set(person.accountId, person.name);
    return [...items].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, "fa"));
  }, [columns]);
  const active = columns.find((c) => c.id === selected);
  const displayed = display === "day" && active ? [active] : columns;
  const [pasteError, setPasteError] = useState("");
  const [filter, setFilter] = useState("");
  const [bulkOpen, setBulkOpen] = useState(false);
  const [picked, setPicked] = useState<number[]>([]);
  const [bulkGrade, setBulkGrade] = useState("");
  const [bulkNote, setBulkNote] = useState("");
  useEffect(() => { setPicked([]); setBulkGrade(""); setBulkNote(""); setFilter(""); setPasteError(""); }, [selected, mode, page, offset]);
  const activeMarks = new Map(active?.people.map((person) => {
    const draft = edits[key(active.id, person.accountId)];
    const mark = draft ?? ("status" in person ? person : person.review?.submissionVersion === person.submissionVersion ? person.review : null);
    const status = active.attendance ? mark?.status : mark && (!draft || !problem(draft, active)) ? "entered" : "missing";
    return [person.accountId, status];
  }));
  const counts = new Map<string, number>();
  for (const status of activeMarks.values()) if (status) counts.set(status, (counts.get(status) ?? 0) + 1);
  const remaining = counts.get(mode === "attendance" ? "unmarked" : "missing") ?? 0;
  const options = mode === "attendance" ? statuses : [{value: "entered", title: "دارای نمره یا معافیت"}, {value: "missing", title: "نیازمند ثبت"}];
  const needle = normalizeSearch(query);
  const visible = people.filter((p) => normalizeSearch(p.name).includes(needle) && (!filter || activeMarks.get(p.id) === filter || (active && edits[key(active.id, p.id)])));
  const eligible = visible.filter((p) => mode === "attendance" ? activeMarks.get(p.id) === "unmarked" : activeMarks.has(p.id));
  const eligibleIds = new Set(eligible.map((p) => p.id));
  const chosen = eligible.filter((p) => picked.includes(p.id));
  const bulkPatch: Partial<Edit> = mode === "attendance"
    ? { status: "present", value: "0" }
    : {
        ...(bulkGrade.trim() && { status: "scored", value: bulkGrade }),
        ...(bulkNote.trim() && { note: bulkNote }),
      };
  function validateBulkGrade() {
    if (!active || mode !== "grades" || !Object.keys(bulkPatch).length) return "";
    for (const { id, name } of chosen) {
      const current = edits[key(active.id, id)] ?? original(active, id)!;
      const message = problem({ ...current, ...bulkPatch }, active);
      if (message) return name + " · " + message;
    }
    return "";
  }
  const bulkError = validateBulkGrade();
  const changed = Object.values(edits);
  const invalid = changed.some((e) => problem(e, columns.find((c) => c.id === e.column)!));
  const needsReason = mode === "grades" && changed.some((e) => (columns.find((c) => c.id === e.column)!.people.find((p) => p.accountId === e.account) as Learner).review);
  const locked = loading || saving || uncertain || conflict;
  const releasePeople = active?.activity?.state === "published" ? (active.people as Learner[]).filter((p) => p.review && !p.review.releasedAt && p.review.submissionVersion === p.submissionVersion) : [];

  const edit = useCallback((column: Column, account: number, patch: Partial<Edit>) => {
    const before = original(column, account);
    if (!before || locked || publishing) return;
    const id = key(column.id, account);
    setEdits((old) => {
      const value = { ...(old[id] ?? before), ...patch };
      const next = { ...old };
      if (sameEdit(before, value)) delete next[id]; else next[id] = value;
      return next;
    });
    setPasteError(""); setNotice(""); setError("");
  }, [locked, publishing]);
  function applyBulk(column: Column, recipients = chosen) {
    if (!editable(column) || !recipients.length || bulkError || !Object.keys(bulkPatch).length) return;
    setEdits((old) => {
      const next = { ...old };
      for (const person of recipients) {
        const id = key(column.id, person.id);
        const before = original(column, person.id)!;
        const value = { ...(old[id] ?? before), ...bulkPatch };
        if (sameEdit(before, value)) delete next[id];
        else next[id] = value;
      }
      return next;
    });
    setPicked([]);
    setBulkGrade("");
    setBulkNote("");
    setNotice("");
    setError("");
  }
  function editable(column: Column) {
    return !locked && !publishing && (column.attendance ? column.attendance.canRecord : course.canGrade && column.activity?.state === "published" && column.activity.opensAt.slice(0, 10) <= course.today);
  }
  const move = useCallback((account: number, column: string, backwards = false) => {
    const fields = [...(table.current?.querySelectorAll<HTMLInputElement>('input[data-grade="true"]') ?? [])].filter((el) => el.dataset.column === column && !el.disabled && el.getClientRects().length > 0);
    const index = fields.findIndex((el) => el.dataset.account === String(account) && el.dataset.column === column);
    const next = fields[index + (backwards ? -1 : 1)];
    next?.focus(); next?.select();
  }, []);

  // Successful attendance sessions are removed from the queue individually.
  // A lost response keeps the exact request ID; retry cannot duplicate a write.
  const execute = useCallback(async () => {
    if (inflight.current) return;
    inflight.current = true; setSaving(true); setError(""); setNotice("");
    let completed = 0;
    try {
      while (pending.current.length) {
        const request = pending.current[0];
        setUncertain(true);
        const response = await fetch(request.url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(request.body), signal: AbortSignal.timeout(30000) });
        const result = await response.json();
        if (!response.ok) {
          if(response.status>=500||response.status===408)throw Error(result.message||"نتیجهٔ ثبت مشخص نیست؛ همان درخواست را پیگیری کنید.");
          setUncertain(false); pending.current = [];
          if (response.status === 409) setConflict(true);
          throw Error(result.message || "ذخیره انجام نشد؛ تغییرات شما محفوظ‌اند.");
        }
        pending.current.shift(); setUncertain(false); completed += request.edits.length;
        setEdits((old) => { const next = { ...old }; for (const e of request.edits) delete next[key(e.column, e.account)]; return next; });
        setColumns((old) => old.map((col) => {
          const own = request.edits.filter((e) => e.column === col.id);
          if (!own.length) return col;
          return { ...col, attendance: col.attendance ? { ...col.attendance, revision: result.revision } : undefined,
            people: col.people.map((person) => {
              const saved = own.find((e) => e.account === person.accountId);
              if (!saved) return person;
              if ("status" in person) return { ...person, status: saved.status as Student["status"], lateMinutes: number(saved.value), note: saved.note };
              return { ...person, review: request.release ? { ...person.review!, releasedAt: new Date().toISOString() } : {
                revision: (person.review?.revision ?? 0) + 1, submissionVersion: person.submissionVersion,
                status: saved.status as "scored" | "exempt", score: saved.status === "exempt" ? 0 : Math.round(number(saved.value) * 100), feedback: saved.note, createdAt: new Date().toISOString(), releasedAt: "",
              }};
            }) };
        }));
      }
      setReason(""); setPublishing(false); setBulkOpen(false); confirm(false);
      setNotice("همهٔ تغییرات با موفقیت ثبت شد."); reload((v) => v + 1);
    } catch (e) {
      setError((completed ? completed.toLocaleString("fa") + " تغییر ثبت شد؛ بقیه ثبت نشدند. " : "") + (pending.current.length ? "پاسخ سرور دریافت نشد؛ نتیجهٔ ثبت را پیگیری کنید." : e instanceof Error ? e.message : "پاسخ ثبت دریافت نشد."));
      if (pending.current.length) setUncertain(true);
    } finally { inflight.current = false; setSaving(false); }
  }, []);

  function save(release = false) {
    if (locked || (release ? !confirmed || !reason.trim() || dirty : !dirty || invalid || (needsReason && !reason.trim()))) return;
    const values: Edit[] = release && active ? releasePeople.map((p) => original(active, p.accountId)!) : changed;
    if (!values.length) return;
    if (values.length > 500) { setError("در هر نوبت حداکثر ۵۰۰ خانه قابل ثبت است؛ بازه را کوچک‌تر کنید."); return; }
    if (mode === "grades") {
      const body: Batch = { requestId: crypto.randomUUID(), action: release ? "release" : "grade", reason, marks: values.map((value) => {
        const col = columns.find((c) => c.id === value.column)!;
        const p = col.people.find((p) => p.accountId === value.account) as Learner;
        return { activityId: col.id, accountId: p.accountId, expectedRevision: p.review?.revision ?? 0, submissionVersion: p.submissionVersion, status: value.status as "scored" | "exempt", score: value.status === "exempt" ? 0 : Math.round(number(value.value) * 100), feedback: value.note };
      }) };
      pending.current = [{ url: root(center) + "/courses/" + course.id + "/grades/batch", body, edits: values, release }];
    } else {
      pending.current = columns.flatMap((col) => {
        const own = values.filter((e) => e.column === col.id);
        return own.length ? [{ url: api(center) + "/" + col.id, edits: own, body: { requestId: crypto.randomUUID(), expectedRevision: col.attendance!.revision, action: "save", outcome: "", reason: "", marks: own.map((e) => ({ accountId: e.account, status: e.status, lateMinutes: number(e.value), note: e.note })) } }] : [];
      });
    }
    void execute();
  }

  function pasteColumn(event: ClipboardEvent<HTMLTableElement>) {
    const field = event.target;
    if (!(field instanceof HTMLInputElement) || !field.dataset.grade || field.disabled) return;
    const text = event.clipboardData.getData("text/plain").replace(/\r\n?/g, "\n").replace(/\n$/, "");
    if (!/[\n\t]/.test(text)) return;
    event.preventDefault();
    const column = columns.find((col) => col.id === field.dataset.column);
    if (!column || !editable(column)) return;
    const start = visible.findIndex((person) => person.id === Number(field.dataset.account));
    const values = text.split("\n");
    if (start < 0 || start + values.length > visible.length || text.includes("\t")) {
      setPasteError("فقط یک ستون، به تعداد ردیف‌های قابل مشاهده از این خانه به بعد، وارد کنید.");
      return;
    }
    const next = { ...edits };
    for (const [index, raw] of values.entries()) {
      const { id, name } = visible[start + index];
      const before = original(column, id);
      const cell = key(column.id, id);
      const current = edits[cell] ?? before;
      const value = raw.trim();
      if (!current || !before || current.status === "exempt" || !/^[0-9۰-۹٠-٩]+([.٫][0-9۰-۹٠-٩]{1,2})?$/.test(value)) {
        setPasteError(name + " · ردیف خالی، معاف یا نامعتبر است. هیچ نمره‌ای جای‌گذاری نشد.");
        return;
      }
      const updated = { ...current, value };
      const message = problem(updated, column);
      if (message) { setPasteError(name + " · " + message + " هیچ نمره‌ای جای‌گذاری نشد."); return; }
      if (sameEdit(before, updated)) delete next[cell];
      else next[cell] = updated;
    }
    if (Object.keys(next).length > 500) { setPasteError("حداکثر ۵۰۰ خانه در یک نوبت قابل ثبت است."); return; }
    setEdits(next);
    setPasteError("");
    setNotice(values.length.toLocaleString("fa") + " نمره جای‌گذاری شد. پیش از ذخیره ردیف‌ها را بررسی کنید.");
  }

  return <section className={`teacher-register m2-register ${styles.register}`} data-mode={mode} data-dirty={dirty || uncertain || saving || undefined} aria-label="دفتر کلاس">
    <h2 className={styles.srOnly}>دفتر کلاس</h2>
    <div className={`${styles.tabs} m2-register-tabs`} role="group" aria-label="نوع دفتر">{([['attendance', 'ثبت حضور'], ['grades', 'ثبت نمره']] as const).map(([v, title]) => <button key={v} type="button" aria-pressed={mode === v} disabled={blocked || loading} onClick={() => { setMode(v); setLayout("auto"); setPage(1); setOffset(0); select(""); setNotice(""); }}>{title}</button>)}</div>
    <div className={`${styles.toolbar} m2-register-toolbar`}>
      <label className={`${styles.search} m2-register-search`}><span className={styles.fieldLabel}>پیدا کردن هنرجو</span><input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="جست‌وجوی هنرجو" /></label>
      <label className={`${styles.columnSelect} m2-register-column`}><span className={styles.fieldLabel}>{mode === "attendance" ? "جلسهٔ منتخب" : "ارزیابی منتخب"}</span><select value={selected} disabled={loading || publishing || saving || uncertain || (mode==="grades"&&dirty)} onChange={(e) => select(e.target.value)}>{columns.length ? columns.map((col) => <option key={col.id} value={col.id}>{date(col.date)} · {col.attendance ? clock(col.attendance.startMinute) : col.title}</option>) : <option value="">موردی نیست</option>}</select></label>
      <details className={`${styles.viewOptions} m2-register-view`}><summary>نمایش دفتر</summary><div className={styles.layoutChoice} role="group" aria-label="نمای دفتر"><button type="button" aria-pressed={display === "day"} onClick={() => setLayout("day")}>ثبت سریع</button><button type="button" aria-pressed={display === "ledger"} onClick={() => setLayout("ledger")}>نمای دفتر</button></div>
      <label className={styles.density}><input type="checkbox" checked={compact} onChange={(e) => setCompact(e.target.checked)} />نمای فشرده</label>
    <div className={styles.range}><small className={styles.count}>{people.length.toLocaleString("fa")} هنرجو</small>
      <button type="button" disabled={blocked || loading || (page === 1 && offset === 0)} onClick={() => offset ? setOffset(Math.max(0, offset - 5)) : (setPage(page - 1), setOffset(0))}>بازهٔ قبل</button>
      <span>{columns.length ? date(columns[0].date) + " تا " + date(columns.at(-1)!.date) : "تاریخ‌های دفتر"}</span>
      <button type="button" disabled={blocked || loading || (offset + 5 >= meta.available && page * meta.size >= meta.total)} onClick={() => offset + 5 < meta.available ? setOffset(offset + 5) : (setPage(page + 1), setOffset(0))}>بازهٔ بعد</button>
      {mode === "attendance" && <button type="button" disabled={blocked || loading} onClick={() => { setPage(1); setOffset(0); select(""); reload((v) => v + 1); }}>نزدیک امروز</button>}
    </div>
      <details className={styles.help}><summary>راهنمای ثبت</summary><p>{mode === "attendance" ? "هر ستون یک جلسه است. «حاضر» گروهی فقط ثبت‌نشده‌های همین فهرست و جلسهٔ منتخب را تغییر می‌دهد؛ وضعیت‌های قبلی حفظ می‌شوند." : "هر ستون یک فعالیت است. Enter: هنرجوی بعدی · Shift+Enter: قبلی · Escape: بازگرداندن خانه. یک ستون نمره را از صفحه‌گسترده در اولین خانه بچسبانید. ترتیب ردیف‌های فیلترشده را بررسی کنید. ذخیرهٔ پیش‌نویس با انتشار نتیجه متفاوت است."}</p></details>
      </details>
    </div>
    {pasteError && <p className={styles.error} role="alert">{pasteError} <button type="button" onClick={() => setPasteError("")}>بستن</button></p>}
    {notice && <p className={styles.notice} role="status">{notice}</p>}
    {error && <div className={styles.error} role="alert"><p>{error}</p>{uncertain ? <><p>نتیجهٔ درخواست مشخص نیست؛ برای پیگیری، همان درخواست دوباره بررسی می‌شود.</p><button disabled={saving} onClick={() => void execute()}>پیگیری نتیجهٔ ثبت</button></> : conflict ? <button disabled={saving} onClick={() => { setEdits({}); setReason(""); setPublishing(false); reload((v) => v + 1); }}>صرف‌نظر از تغییرات باقی‌مانده و دریافت نسخهٔ تازه</button> : <button disabled={blocked} onClick={() => reload((v) => v + 1)}>دریافت دوبارهٔ دفتر</button>}</div>}
    {loading ? <div className={styles.loading} role="status"><progress aria-label="دریافت دفتر کلاس" /><span>در حال دریافت تاریخ‌ها و فهرست کامل هنرجویان…</span></div> : !columns.length ? <div className={styles.empty}><h3>{mode === "attendance" ? "جلسهٔ قابل مشاهده‌ای در این بخش نیست" : "ارزیابی منتشرشده‌ای در این بخش نیست"}</h3><p>{mode === "attendance" ? "جلسات باید منتشر شده باشند و اختیار مشاهدهٔ دفتر را داشته باشید." : "برای ثبت نمره، ابتدا یک تکلیف یا ارزیابی کلاسی تعریف و منتشر کنید."}</p>{mode === "grades" && (course.canAssign || course.canGrade) && <Link className="learning-link" href={base(center) + "/" + course.id + "/activities/new"}>تعریف فعالیت جدید</Link>}</div> : <>
      <div className={`${styles.actions} m2-register-actions`}>
      {active && <div className={`${styles.activeSummary} m2-register-summary`}><div><strong>{mode === "attendance" ? date(active.date) + " · " + clock(active.attendance!.startMinute) : active.title}</strong><small>{active.attendance ? outcomeTitle(active.attendance) : "سقف نمره " + score(active.activity!.maxScore) + (active.activity!.moduleTitle ? " · " + active.activity!.moduleTitle : "")}</small></div><div>
        {active.attendance ? <><button type="button" disabled={!editable(active) || !eligible.length} onClick={() => applyBulk(active, eligible)} aria-label="همهٔ ثبت‌نشده‌های فهرست فعلی حاضرند">همهٔ ثبت‌نشده‌ها حاضرند</button><Link href={`/workspace/${encodeURIComponent(center)}/attendance/${active.id}`}>جزئیات جلسه</Link></> : <>{course.canRelease && releasePeople.length > 0 && <button type="button" disabled={blocked || !releasePeople.length} onClick={() => { setPublishing(true); setReason("انتشار نمره‌های بررسی‌شده"); confirm(false); }}>نمایش {releasePeople.length.toLocaleString("fa")} نمره به هنرجویان</button>}<Link href={base(center) + "/" + course.id + "/activities/" + active.id}>جزئیات فعالیت</Link></>}
      </div></div>}
      {active && <div className={`${styles.bulkTools} m2-register-bulk`}>
        <label><span className={styles.srOnly}>فیلتر وضعیت {mode === "attendance" ? "حضور" : "نمره"}</span>
          <select value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="">همهٔ وضعیت‌ها</option>
            {options.map((option) => <option key={option.value} value={option.value}>{option.title} ({(counts.get(option.value) ?? 0).toLocaleString("fa")})</option>)}
          </select>
        </label>
        {editable(active) && <details open={bulkOpen} onToggle={(e) => { setBulkOpen(e.currentTarget.open); if (!e.currentTarget.open) setPicked([]); }}><summary>ویرایش گروهی</summary>
          <label><input type="checkbox" checked={chosen.length > 0 && chosen.length === eligible.length}
            onChange={(e) => setPicked(e.target.checked ? eligible.map((p) => p.id) : [])} /> انتخاب فهرست فعلی</label>
          {mode === "grades" && <>
            <label>نمرهٔ مشترک<input inputMode="decimal" value={bulkGrade} onChange={(e) => setBulkGrade(e.target.value)} /></label>
            <label>بازخورد مشترک<textarea rows={2} maxLength={4000} value={bulkNote} onChange={(e) => setBulkNote(e.target.value)} /></label>
            <small>فقط فیلدهای پرشده جایگزین می‌شوند. برای ثبت بازخورد، نمره یا معافیت لازم است.</small>
            {bulkError && <small role="alert">{bulkError}</small>}
          </>}
          <button type="button" disabled={!chosen.length || !!bulkError || !Object.keys(bulkPatch).length}
            onClick={() => applyBulk(active)}>{mode === "grades" ? bulkNote.trim() ? "اعمال تغییرات" : "اعمال نمره" : "علامت‌زدن به‌عنوان حاضر"} برای {chosen.length.toLocaleString("fa")} نفر</button>
        </details>}
      </div>}
      </div>
      {active && <div className={`${styles.meter} m2-register-meter`}>
        <span>{mode === "grades" ? "نیازمند نمره" : "ثبت‌نشده"} · {remaining.toLocaleString("fa")} از {active.people.length.toLocaleString("fa")}</span>
        <progress value={active.people.length - remaining} max={active.people.length || 1} aria-label="پیشرفت ثبت" />
        <span>{mode === "grades" ? "ذخیره بدون انتشار" : outcomeTitle(active.attendance!)}</span>
      </div>}
      <div ref={table} className={`${styles.tableWrap} m2-register-table`} data-layout={display} data-compact={compact || undefined} tabIndex={0} role="region" aria-label="دفتر قابل پیمایش؛ نام‌ها در سمت راست ثابت هستند">
        <table className={`${styles.ledger} m2-register-ledger`} onPaste={pasteColumn}><caption className={styles.srOnly}>{course.title}، {mode === "attendance" ? "حضور و غیاب" : "نمره‌های فعالیت‌ها"}</caption><thead><tr><th scope="col">هنرجو <small>{visible.length.toLocaleString("fa")} نفر</small></th>{displayed.map((col) => <th scope="col" key={col.id} data-selected={col.id === selected || undefined} data-current={col.date === course.today || undefined}><button type="button" disabled={saving||uncertain||publishing||(mode==="grades"&&dirty)} onClick={() => select(col.id)} aria-pressed={selected === col.id}><span>{new Intl.DateTimeFormat("fa-IR", { weekday: "short", timeZone: "UTC" }).format(new Date(col.date + "T12:00:00Z"))} {date(col.date)}</span><strong>{col.attendance ? clock(col.attendance.startMinute) + "–" + clock(col.attendance.endMinute) : col.title}</strong><small>{col.date === course.today ? "امروز · " : ""}{col.attendance ? outcomeTitle(col.attendance) : "از " + score(col.activity!.maxScore)}</small></button></th>)}</tr></thead>
          <tbody>{visible.map((person, i) => <tr key={person.id}><th scope="row"><span>{(i + 1).toLocaleString("fa")}</span><span className="m2-student-avatar" aria-hidden="true">{person.name.trim().split(/\s+/).slice(0, 2).map((w) => w.charAt(0)).join("")}</span><strong>{person.name}</strong>{bulkOpen && active && editable(active) && eligibleIds.has(person.id) && <input type="checkbox" aria-label={"انتخاب " + person.name} checked={picked.includes(person.id)} onChange={(e) => setPicked(e.target.checked ? [...picked, person.id] : picked.filter((id) => id !== person.id))} />}</th>{displayed.map((col) => <td key={col.id} data-selected={col.id === selected || undefined}><RegisterCell
            column={col} account={person.id} name={person.name} center={center} courseId={course.id}
            draft={edits[key(col.id, person.id)]} allowed={!!editable(col)} selected={col.id === selected}
            select={select} edit={edit} move={move}
          /></td>)}</tr>)}</tbody>
        </table>{!visible.length && <p className={styles.empty}>هنرجویی برای این جست‌وجو پیدا نشد.</p>}
      </div>
    </>}
    {publishing && active && <section className={styles.publish} aria-label="پیش‌نمایش انتشار نمره"><h3>انتشار نتیجهٔ «{active.title}»</h3><p>این {releasePeople.length.toLocaleString("fa")} نتیجه برای هنرجویان قابل مشاهده می‌شود. جست‌وجوی نام، محدودهٔ انتشار را تغییر نمی‌دهد.</p><ul>{releasePeople.map((p) => <li key={p.accountId}>{p.name}<strong>{p.review!.status === "exempt" ? "معاف" : score(p.review!.score)}</strong></li>)}</ul><label>دلیل انتشار<textarea value={reason} maxLength={1000} disabled={saving || uncertain} onChange={(e) => setReason(e.target.value)} /></label><label className={styles.check}><input type="checkbox" checked={confirmed} disabled={saving || uncertain} onChange={(e) => confirm(e.target.checked)} />انتشار این نتایج را تأیید می‌کنم.</label><div><button type="button" disabled={!confirmed || !reason.trim() || locked} onClick={() => save(true)}>تأیید انتشار نتایج</button><button type="button" disabled={saving || uncertain} onClick={() => { setPublishing(false); setReason(""); confirm(false); }}>انصراف از انتشار</button></div></section>}
    {dirty && mode === "grades" && needsReason && <label className={styles.reason}>دلیل اصلاح نمره‌های قبلی<textarea maxLength={1000} disabled={saving || uncertain} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="دلیل اصلاح برای تاریخچهٔ نمره‌ها" /></label>}
    {invalid && <div className={styles.error} role="alert">یک یا چند خانه مقدار نامعتبر دارند. <button type="button" onClick={() => { const bad = changed.find((e) => problem(e, columns.find((c) => c.id === e.column)!)); if (bad) { setQuery(""); setFilter(""); select(bad.column); setLayout("day");
        requestAnimationFrame(() => table.current?.querySelector<HTMLElement>('[aria-invalid="true"], input[type=number]:invalid')?.focus()); } }}>نمایش خانهٔ نامعتبر</button></div>}
    {!dirty && !uncertain && !saving && active && <div className="m2-register-cta"><button type="button" disabled title="تغییری برای ذخیره نیست">ذخیرهٔ {mode === "grades" ? "نمره‌ها" : "حضور"}</button></div>}
    {(dirty || uncertain || saving) && <footer className={`${styles.savebar} m2-register-savebar`}><div aria-live="polite"><strong>{saving ? "در حال ثبت…" : uncertain ? "نتیجهٔ ثبت نیازمند پیگیری است" : dirty ? changed.length.toLocaleString("fa") + " خانهٔ ذخیره‌نشده" : "تغییر ذخیره‌نشده‌ای ندارید"}</strong><small>{mode === "grades" ? "ذخیرهٔ گروهی پیش‌نویس؛ بدون انتشار برای هنرجویان" : "ثبت هر جلسه مستقل است؛ نهایی‌سازی از جزئیات جلسه"}{query && dirty ? " · تغییرات خارج از جست‌وجو هم ذخیره می‌شوند" : ""}</small></div><button type="button" className={styles.save} disabled={!dirty || locked || publishing || invalid || (needsReason && !reason.trim())} onClick={() => save()}>ذخیرهٔ {mode === "grades" ? "نمره‌ها" : "حضور و غیاب"}</button>{dirty && <button type="button" disabled={saving || uncertain} onClick={() => { setEdits({}); setError(""); setNotice(""); setPasteError(""); setReason(""); }}>بازگرداندن تغییرات</button>}</footer>}
  </section>;
}

const RegisterCell = memo(function RegisterCell({
  column, account, name, draft, allowed, selected, select, edit, move, center, courseId,
}: {
  column: Column; account: number; name: string; draft?: Edit; allowed: boolean;
  selected: boolean; select: (id: string) => void; center: string; courseId: string;
  edit: (column: Column, account: number, patch: Partial<Edit>) => void;
  move: (account: number, column: string, backwards?: boolean) => void;
}) {
    const before = original(column, account);
    if (!before) return <span className={styles.notEnrolled}>عضو این فهرست نیست</span>;
    const value = draft ?? before, changed = !!draft;
    const message = changed ? problem(value, column) : "";
    const person = column.people.find((p) => p.accountId === account)!;
    const errorId = "register-error-" + column.id + "-" + account;
    return <div className={styles.cell} data-dirty={changed || undefined}>
      {column.attendance ? <>
        {allowed && !selected ? <button className={styles.historyStatus} type="button" onClick={() => select(column.id)} aria-label={"ویرایش حضور " + name + "، " + date(column.date)}>{statusTitle(value.status)}{value.status === "late" ? " · " + value.value + "′" : ""}</button> : allowed ? <AttendanceControl value={value} name={name + "، " + date(column.date)} disabled={false} duration={column.attendance.endMinute - column.attendance.startMinute} onChange={(patch) => edit(column, account, patch)} /> : <span>{statusTitle(value.status)}{value.status === "late" ? " · " + value.value + " دقیقه" : ""}{value.note ? " · " + value.note : ""}</span>}
      </> : <>
        <div className={styles.gradeInput}>
          <input data-grade="true" data-column={column.id} data-account={account} aria-label={"نمرهٔ " + name + "، " + column.title} aria-invalid={!!message} aria-describedby={message ? errorId : undefined}
            inputMode="decimal" autoComplete="off" placeholder={value.status === "exempt" ? "معاف" : "—"} value={value.status === "exempt" ? "" : value.value} disabled={!allowed || value.status === "exempt"}
            onFocus={(e) => e.currentTarget.select()}
            onChange={(e) => edit(column, account, { value: e.target.value })}
            onKeyDown={(e) => {
              if (["Enter", "ArrowDown", "ArrowUp"].includes(e.key)) {
                e.preventDefault();
                if (!message) move(account, column.id, e.key === "ArrowUp" || (e.key === "Enter" && e.shiftKey));
              }
              if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && !message) {
                const row = e.currentTarget.closest("tr");
                const fields = [...(row?.querySelectorAll<HTMLInputElement>("input[data-grade]:enabled") ?? [])].filter((input) => input.getClientRects().length);
                const next = fields[fields.indexOf(e.currentTarget) + (e.key === "ArrowLeft" ? 1 : -1)];
                if (next) { e.preventDefault(); next.focus(); next.select(); }
              }
              if (e.key === "Escape") { e.preventDefault(); edit(column, account, before); }
            }} />
          <span>از {score(column.activity!.maxScore)}</span><div className={styles.mobileNext}><button type="button" disabled={!allowed || !!message} onClick={() => move(account, column.id)}>بعدی</button></div>
        </div>
        <details className={styles.more}>
          <summary>{value.status === "exempt" ? "معاف" : value.note ? "بازخورد دارد" : "جزئیات"}</summary>
          <label>وضعیت<select aria-label={"نوع نمرهٔ " + name + "، " + column.title} disabled={!allowed} value={value.status} onChange={(e) => edit(column, account, { status: e.target.value, value: e.target.value === "exempt" ? "0" : before.value })}><option value="scored">نمره</option><option value="exempt">معاف</option></select></label>
          <label>بازخورد<textarea aria-label={"بازخورد " + name + "، " + column.title} disabled={!allowed} maxLength={4000} value={value.note} onChange={(e) => edit(column, account, { note: e.target.value })} /></label>
          <Link href={base(center) + "/" + courseId + "/activities/" + column.id + "/work?account=" + account}>تحویل و سابقه</Link>
        </details>
        {"review" in person && <small className={styles.reviewState}>{person.review && person.review.submissionVersion !== person.submissionVersion ? "تحویل تازه؛ ارزیابی قبلی" : person.review?.releasedAt ? "منتشرشده" : person.review ? "پیش‌نویس؛ منتشر نشده" : ""}</small>}
      </>}
      {message && <small className={styles.cellError} id={errorId}>{message}</small>}
      {changed && <span className={styles.changeLabel}>ویرایش‌شده</span>}
    </div>;
});
