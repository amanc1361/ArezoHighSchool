"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { PersianDateTimeField } from "../../components/forms/PersianDateTimeField";
import { addDays } from "../../lib/persian-date";
import { Files } from "./Files";
import { useCommand } from "./useCommand";
import { CommandStatus } from "./CommandStatus";
import {
  root,
  base,
  number,
  date,
  timeOf,
  type Course,
  type Activity,
  type Input,
  type File,
  type Result,
  type Command,
} from "./types";
export const emptyInput = (c: Course, session = ""): Input => {
  const day = c.today < c.startsOn ? c.startsOn : c.today;
  const due = addDays(day, 7) > c.endsOn ? c.endsOn : addDays(day, 7);
  return {
    title: "",
    body: "",
    kind: c.canAssign ? "assignment" : "assessment",
    moduleIndex: 0,
    opensAt: day + "T09:00",
    dueAt: due + "T23:59",
    maxScore: 2000,
    weight: 1,
    allowLate: false,
    sessionId: session,
    fileIds: [],
  };
};
export function ActivityForm({
  center,
  course,
  activity,
  files: initialFiles = [],
  session = "",
  onSaved,
  onStateChange,
}: {
  center: string;
  course: Course;
  activity?: Activity;
  files?: File[];
  session?: string;
  onSaved?: (result: Result) => void;
  onStateChange?: (dirty: boolean, busy: boolean) => void;
}) {
  const router = useRouter(),
    cmd = useCommand();
  const initial: Input = activity || emptyInput(course, session);
  const [v, V] = useState<Input>(initial),
    [files, F] = useState(initialFiles),
    [maxScore, Max] = useState(String(initial.maxScore / 100)),
    [dirty, D] = useState(false),
    [error, E] = useState(""),
    [uploadBusy, UB] = useState(false);
  const [stored, setStored] = useState<Result | null>(activity ? { id: activity.id, revision: activity.revision } : null);
  const [queued, setQueued] = useState<{ key: string; file: globalThis.File }[]>([]);
  const [partial, setPartial] = useState(false);
  const phase = useRef<"save" | "attach">("save");
  const pendingValue = useRef<Input | null>(null);
  const busy = cmd.busy || cmd.uncertain || uploadBusy;
  useEffect(() => onStateChange?.(dirty, busy), [dirty, busy, onStateChange]);
  useEffect(() => {
    if (!dirty) return;
    const unload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    const click = (e: MouseEvent) => {
      if (
        e.target instanceof Element &&
        e.target.closest("a[href]") &&
        !e.target.closest("a[download]")
      ) {
        e.preventDefault();
        e.stopPropagation();
        E("ابتدا پیش‌نویس را ذخیره یا از تغییرات صرف‌نظر کنید.");
      }
    };
    window.addEventListener("beforeunload", unload);
    document.addEventListener("click", click, true);
    return () => {
      window.removeEventListener("beforeunload", unload);
      document.removeEventListener("click", click, true);
    };
  }, [dirty]);
  function edit(patch: Partial<Input>) {
    V((old) => ({ ...old, ...patch }));
    D(true);
    E("");
  }
  function finish(result: Result) {
    D(false);
    if (onSaved) onSaved(result);
    else router.push(base(center) + "/" + course.id + "/activities/" + result.id);
  }
  async function saved(result: Result | null) {
    if (!result) return;
    setStored(result);
    if (phase.current === "attach" || !queued.length) { finish(result); return; }
    UB(true);
    setPartial(true);
    const uploaded = [...files];
    try {
      for (const item of queued) {
        const response = await fetch(root(center) + "/activities/" + result.id + "/files", {
          method: "POST",
          headers: { "Content-Type": "application/octet-stream", "X-Filename": encodeURIComponent(item.file.name) },
          body: item.file,
        });
        const file = await response.json();
        if (!response.ok) throw Error(file.message || "بارگذاری فایل انجام نشد.");
        uploaded.push(file as File);
        F([...uploaded]);
        setQueued((old) => old.filter((q) => q.key !== item.key));
      }
      phase.current = "attach";
      const attached = await cmd.send<Result>(root(center) + "/courses/" + course.id + "/activities/" + result.id, {
        requestId: crypto.randomUUID(), expectedRevision: result.revision, action: "save", reason: "",
        value: { ...pendingValue.current!, fileIds: uploaded.map((f) => f.id) },
      } satisfies Command);
      if (attached) finish(attached);
    } catch (failure) {
      E((failure instanceof Error ? failure.message : "بارگذاری کامل نشد.") + " متن پیش‌نویس ذخیره شده است؛ فایل‌های باقی‌مانده را دوباره ثبت یا از فهرست حذف کنید.");
    } finally { UB(false); }
  }
  async function save() {
    if (busy) return;
    if (course.modules.length && !v.moduleIndex) { E("پودمان فعالیت را انتخاب کنید."); return; }
    const n = number(maxScore);
    if (
      !Number.isFinite(n) ||
      n <= 0 ||
      n > 100 ||
      Math.abs(n * 100 - Math.round(n * 100)) > 1e-6
    ) {
      E("سقف نمره را بین ۰٫۰۱ و ۱۰۰، با حداکثر دو رقم اعشار وارد کنید.");
      return;
    }
    const value: Input = {
      title: v.title,
      body: v.body,
      kind: v.kind,
      moduleIndex: v.moduleIndex,
      opensAt: v.opensAt,
      dueAt: v.dueAt,
      maxScore: Math.round(n * 100),
      weight: v.weight,
      allowLate: v.allowLate,
      sessionId: v.sessionId,
      fileIds: files.map((f) => f.id),
    };
    phase.current = "save";
    pendingValue.current = value;
    const body: Command = {
      requestId: crypto.randomUUID(),
      expectedRevision: stored?.revision || 0,
      action: "save",
      reason: "",
      value,
    };
    await saved(
      await cmd.send<Result>(
        root(center) +
          "/courses/" +
          course.id +
          "/activities" +
          (stored ? "/" + stored.id : ""),
        body,
      ),
    );
  }
  return (
    <form
      className="learning-form"
      onInvalidCapture={(event) => {
        if (event.target instanceof Element) {
          const details = event.target.closest("details");
          if (details) details.open = true;
        }
      }}
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <CommandStatus
        {...cmd}
        onRetry={async () => { await saved(await cmd.retry<Result>()); }}
      />
      {error && (
        <p className="learning-error" role="alert">
          {error}
        </p>
      )}
      <fieldset disabled={busy || !course.active}>
        <div className="learning-form-grid">
          <label>
            نوع فعالیت
            <select
              aria-label="نوع فعالیت"
              value={v.kind}
              onChange={(e) => edit({ kind: e.target.value as Input["kind"] })}
            >
              {course.canAssign && (
                <option value="assignment">تکلیف با تحویل هنرجو</option>
              )}
              {course.canGrade && (
                <option value="assessment">ارزیابی کلاسی / عملی</option>
              )}
            </select>
          </label>
          {course.modules.length > 0 && (
            <label>
              پودمان
              <select
                aria-label="پودمان فعالیت"
                value={v.moduleIndex}
                onChange={(e) => edit({ moduleIndex: Number(e.target.value) })}
              >
                <option value={0} disabled>انتخاب پودمان</option>
                {course.modules.map((name, i) => (
                  <option key={i} value={i + 1}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        <label>
          عنوان فعالیت
          <input
            required
            maxLength={200}
            value={v.title}
            onChange={(e) => edit({ title: e.target.value })}
          />
        </label>
        <label>
          شرح و راهنمای فعالیت
          <textarea
            aria-label="شرح و راهنمای فعالیت"
            value={v.body}
            maxLength={12000}
            rows={6}
            onChange={(e) => edit({ body: e.target.value })}
          />
        </label>
        <div className="learning-form-grid">
          <PersianDateTimeField
            label="موعد تحویل / ارزیابی"
            value={v.dueAt}
            onChange={(dueAt) => edit({ dueAt })}
          />
        </div>
        <details className="learning-more">
          <summary>تنظیمات بیشتر — آغاز دسترسی، نمره و تحویل دیرهنگام</summary>
          <PersianDateTimeField label="آغاز دسترسی" value={v.opensAt} onChange={(opensAt) => edit({ opensAt })} />
        <div className="learning-form-grid">
          <label>
            سقف نمره
            <input
              required
              inputMode="decimal"
              value={maxScore}
              onChange={(e) => {
                Max(e.target.value);
                D(true);
              }}
            />
          </label>
          <label>
            وزن در میانگین آموزشی
            <input
              required
              type="number"
              min={1}
              max={1000}
              step={1}
              value={v.weight}
              onChange={(e) => edit({ weight: Number(e.target.value) })}
            />
          </label>
        </div>
        {v.kind === "assignment" && (
          <label className="learning-check">
            <input
              type="checkbox"
              checked={v.allowLate}
              onChange={(e) => edit({ allowLate: e.target.checked })}
            />
            تحویل پس از موعد با برچسب دیرهنگام مجاز باشد.
          </label>
        )}
        {v.sessionId && (
          <p className="learning-hint">
            این فعالیت به جلسهٔ انتخاب‌شدهٔ همین درس متصل است.
            <button type="button" onClick={() => edit({ sessionId: "" })}>
              برداشتن ارتباط جلسه
            </button>
          </p>
        )}
        </details>
        <p className="learning-hint">آغاز دسترسی: {date(v.opensAt.slice(0, 10))} · <bdi>{timeOf(v.opensAt)}</bdi> · سقف نمره: {maxScore} · وزن: {v.weight.toLocaleString("fa")} · {v.kind === "assignment" && v.allowLate ? "تحویل دیرهنگام مجاز" : "تحویل دیرهنگام غیرفعال"}</p>
        {activity && <Files onBusyChange={UB} center={center} id={activity.id} files={files} onChange={(f) => { F(f); D(true); }} disabled={busy} />}
        {!activity && <div className="learning-upload">
          <label className="learning-file-trigger">انتخاب عکس یا فایل راهنما
            <input type="file" multiple accept=".pdf,.png,.jpg,.jpeg,.txt,.docx,.xlsx" disabled={busy || files.length + queued.length >= 5}
              onChange={(event) => {
                const selected = Array.from(event.target.files || []);
                event.target.value = "";
                if (selected.length + queued.length + files.length > 5) { E("حداکثر ۵ فایل انتخاب کنید."); return; }
                if (selected.some((f) => !f.size || f.size > 10 * 1024 * 1024 || !/\.(pdf|png|jpe?g|txt|docx|xlsx)$/i.test(f.name))) { E("فایل باید غیرخالی، از نوع مجاز و حداکثر ۱۰ مگابایت باشد."); return; }
                setQueued((old) => [...old, ...selected.map((file) => ({ key: crypto.randomUUID(), file }))]); D(true); E("");
              }} />
          </label>
          <small>حداکثر ۵ فایل، هر فایل ۱۰ مگابایت؛ PDF، PNG/JPEG، متن، Word یا Excel. فایل‌ها هنگام ذخیرهٔ پیش‌نویس بارگذاری می‌شوند.</small>
          <ul className="learning-files">
            {files.map((file) => <li key={file.id}>{file.name} · بارگذاری‌شده <button type="button" onClick={() => { F(files.filter((f) => f.id !== file.id)); D(true); }}>برداشتن فایل</button></li>)}
            {queued.map((item) => <li key={item.key}>{item.file.name} · منتظر بارگذاری <button type="button" onClick={() => { setQueued((old) => old.filter((q) => q.key !== item.key)); D(true); }}>برداشتن فایل</button></li>)}
          </ul>
        </div>}
        {partial && <p className="learning-hint" role="status">متن پیش‌نویس ذخیره شده است؛ تکمیل اتصال فایل‌ها با ذخیرهٔ موفق تأیید می‌شود.</p>}
        <div className="learning-actions learning-draft-actions">
          <button className="learning-primary" disabled={busy}>
            {uploadBusy ? "در حال بارگذاری و اتصال فایل‌ها…" : cmd.busy ? "در حال ذخیره…" : queued.length ? "ذخیرهٔ پیش‌نویس همراه فایل‌ها" : "ذخیرهٔ پیش‌نویس"}
          </button>
          {dirty && (
            <button
              type="button"
              onClick={() => {
                if (stored && !activity) { D(false); router.push(base(center) + "/" + course.id + "/activities/" + stored.id); return; }
                V(initial);
                setQueued([]);
                F(initialFiles);
                Max(String(initial.maxScore / 100));
                D(false);
                E("");
              }}
            >
              {stored && !activity ? "صرف‌نظر از تغییرات باقی‌مانده و بازکردن پیش‌نویس" : "صرف‌نظر از تغییرات"}
            </button>
          )}
        </div>
      </fieldset>
    </form>
  );
}
