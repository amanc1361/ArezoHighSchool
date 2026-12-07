"use client";
import { useEffect, useState } from "react";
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
    moduleIndex: c.modules.length ? 1 : 0,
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
  function saved(result: Result | null) {
    if (!result) return;
    D(false);
    if (onSaved) onSaved(result);
    else
      router.push(base(center) + "/" + course.id + "/activities/" + result.id);
  }
  async function save() {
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
    const body: Command = {
      requestId: crypto.randomUUID(),
      expectedRevision: activity?.revision || 0,
      action: "save",
      reason: "",
      value,
    };
    saved(
      await cmd.send<Result>(
        root(center) +
          "/courses/" +
          course.id +
          "/activities" +
          (activity ? "/" + activity.id : ""),
        body,
      ),
    );
  }
  return (
    <form
      className="learning-form"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <CommandStatus
        {...cmd}
        onRetry={async () => saved(await cmd.retry<Result>())}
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
            label="آغاز دسترسی"
            value={v.opensAt}
            onChange={(opensAt) => edit({ opensAt })}
          />
          <PersianDateTimeField
            label="موعد تحویل / ارزیابی"
            value={v.dueAt}
            onChange={(dueAt) => edit({ dueAt })}
          />
        </div>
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
        {activity ? (
          <Files
            onBusyChange={UB}
            center={center}
            id={activity.id}
            files={files}
            onChange={(f) => {
              F(f);
              D(true);
            }}
            disabled={busy}
          />
        ) : (
          <p className="learning-hint">
            ابتدا پیش‌نویس را ذخیره کنید؛ سپس فایل‌های راهنما را اضافه و
            پیش‌نویس را دوباره ذخیره کنید.
          </p>
        )}
        <div className="learning-actions">
          <button className="learning-primary" disabled={busy}>
            {cmd.busy ? "در حال ذخیره…" : "ذخیرهٔ پیش‌نویس"}
          </button>
          {dirty && (
            <button
              type="button"
              onClick={() => {
                V(initial);
                F(initialFiles);
                Max(String(initial.maxScore / 100));
                D(false);
                E("");
              }}
            >
              صرف‌نظر از تغییرات
            </button>
          )}
        </div>
      </fieldset>
    </form>
  );
}
