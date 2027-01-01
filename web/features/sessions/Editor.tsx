"use client";
import { useSoftReload } from "../workspace/SoftReload";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { AsyncRecordPicker } from "../../components/forms/AsyncRecordPicker";
import { PersianDateField } from "../../components/forms/PersianDateField";
import { DeleteButton } from "../deletion/DeleteButton";
import { RecordActions } from "../deletion/RecordActions";
import { ReportPanel } from "./ReportPanel";
import {
  inputOf,
  clock,
  type Choice,
  type Input,
  type Detail,
  type Report,
} from "./types";
export function SessionEditor({
  center,
  year,
  initial,
  canManage,
}: {
  center: string;
  year: Choice;
  initial?: Detail;
  canManage: boolean;
}) {
  const softReload = useSoftReload();
  const router = useRouter(),
    api = "/api/centers/" + encodeURIComponent(center) + "/session-drafts",
    [value, V] = useState<Input>(
      initial
        ? inputOf(initial.draft)
        : {
            yearId: year.id,
            offeringId: "",
            spaceId: "",
            date: "",
            startMinute: 480,
            endMinute: 540,
            lessonKind: "theory",
            instructorIds: [],
            note: "",
            enabled: true,
          },
    ),
    [saved, S] = useState(initial?.draft),
    [report, R] = useState<Report | undefined>(initial?.report),
    [reportKey, K] = useState(
      initial ? JSON.stringify(inputOf(initial.draft)) : "",
    ),
    [reason, Reason] = useState(""),
    [error, E] = useState(""),
    [checkError, CE] = useState(""),
    [busy, B] = useState(false),
    [checking, C] = useState(false),
    [dirty, D] = useState(false),
    [stale, X] = useState(false),
    [offeringTitle, OT] = useState(initial?.draft.offeringTitle || ""),
    [spaceTitle, ST] = useState(initial?.draft.spaceTitle || ""),
    [teachers, T] = useState<Choice[]>(initial?.draft.instructors || []),
    [pending, P] = useState<Choice | null>(null);
  const request = useRef<string | null>(null),
    generation = useRef(0);
  const fingerprint = JSON.stringify(value);
  useEffect(() => {
    const handler = (event: BeforeUnloadEvent) => {
      if (dirty) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirty]);
  function edit(patch: Partial<Input>) {
    V((old) => ({ ...old, ...patch }));
    D(true);
    request.current = null;
    E("");
    generation.current++;
  }
  function complete() {
    return (
      value.offeringId &&
      value.spaceId &&
      value.date &&
      value.instructorIds.length &&
      value.startMinute >= 0 &&
      value.endMinute > value.startMinute &&
      value.endMinute <= 1440
    );
  }
  function chooseOffering(item: Choice) {
    OT(item.title);
    ST(item.preferredSpaceTitle);
    T([]);
    edit({
      offeringId: item.id,
      spaceId: item.preferredSpaceId,
      instructorIds: [],
    });
    P(null);
  }
  async function check() {
    if (!complete()) {
      CE("ارائه، فضای برگزاری، دبیران و تاریخ و ساعت معتبر را کامل کنید.");
      return;
    }
    const started = generation.current;
    C(true);
    CE("");
    try {
      const r = await fetch(api + "/check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: saved?.id || "", value }),
      });
      if (!r.ok) throw Error((await r.json()).message);
      const next: Report = await r.json();
      if (started === generation.current) {
        R(next);
        K(fingerprint);
      }
    } catch (e) {
      if (started === generation.current) {
        CE(e instanceof Error ? e.message : "بررسی انجام نشد.");
        K("");
      }
    } finally {
      C(false);
    }
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (!canManage || !complete() || !reason.trim()) {
      E("مشخصات جلسه و دلیل ثبت یا تغییر را کامل کنید.");
      return;
    }
    B(true);
    E("");
    request.current ??= crypto.randomUUID();
    try {
      const r = await fetch(api + (saved ? "/" + saved.id : ""), {
        method: saved ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          requestId: request.current,
          expectedRevision: saved?.revision || 0,
          reason,
          value,
        }),
      });
      if (!r.ok) {
        X(r.status === 409);
        throw Error((await r.json()).message);
      }
      const result: Detail = await r.json();
      S(result.draft);
      V(inputOf(result.draft));
      R(result.report);
      K(JSON.stringify(inputOf(result.draft)));
      D(false);
      Reason("");
      request.current = null;
      E("پیش‌نویس ذخیره شد؛ نتیجهٔ بررسی به‌روز شد.");
      if (!saved)
        router.replace(
          "/workspace/" +
            encodeURIComponent(center) +
            "/calendar/sessions/" +
            result.draft.id,
        );
      router.refresh();
    } catch (e) {
      E(
        e instanceof Error
          ? e.message
          : "تأیید ذخیره دریافت نشد؛ همان درخواست را دوباره ارسال کنید.",
      );
    } finally {
      B(false);
    }
  }
  return (
    <div className="session-editor-layout">
      <form
        className="session-editor"
        onSubmit={save}
        aria-label="پیش‌نویس جلسه"
      >
        <div className="session-editor-heading">
          <div>
            <span className="session-eyebrow">
              {saved
                ? "پیش‌نویس · نسخهٔ " + saved.revision.toLocaleString("fa")
                : "جلسهٔ جدید"}
            </span>
            <h2>{saved?.offeringTitle || "مشخصات جلسه"}</h2>
            <p>
              {dirty ? "تغییرات ذخیره نشده" : year.title} · ساعت‌ها بر اساس{" "}
              <bdi>{year.timezone}</bdi>
            </p>
            <button
              type="button"
              className="session-mobile-check session-secondary"
              disabled={checking || busy}
              onClick={() => {
                check();
                document
                  .getElementById("session-report")
                  ?.scrollIntoView({ behavior: "smooth", block: "start" });
              }}
            >
              بررسی موانع جلسه
            </button>
          </div>
          {saved && (
            <RecordActions>
              <DeleteButton
                center={center}
                resource="session-drafts"
                recordKey={saved.id}
                redirectTo={
                  "/workspace/" + center + "/calendar/sessions?year=" + year.id
                }
              />
            </RecordActions>
          )}
        </div>
        <fieldset
          disabled={busy || stale || !canManage}
          className="session-editor-fields"
        >
          <section>
            <div className="session-section-heading">
              <span>۱</span>
              <h3>ارائه و فضای برگزاری</h3>
            </div>
            <div className="session-two">
              <AsyncRecordPicker<Choice>
                label="ارائهٔ درس جلسه"
                endpoint={
                  api +
                  "/options?" +
                  new URLSearchParams({ kind: "offerings", yearId: year.id })
                }
                value={value.offeringId}
                selectedTitle={offeringTitle}
                onChange={(item) => {
                  if (item.id === value.offeringId) return;
                  if (value.offeringId) P(item);
                  else chooseOffering(item);
                }}
              />
              <AsyncRecordPicker<Choice>
                label="فضای برگزاری جلسه"
                endpoint={
                  api +
                  "/options?" +
                  new URLSearchParams({ kind: "spaces", yearId: year.id })
                }
                value={value.spaceId}
                selectedTitle={spaceTitle}
                onChange={(item) => {
                  ST(item.title);
                  edit({ spaceId: item.id });
                }}
              />
            </div>
            {pending && (
              <div className="session-notice">
                <p>
                  با تغییر ارائه به «{pending.title}»، دبیران قبلی پاک و فضای
                  پیشنهادی ارائه انتخاب می‌شود.
                </p>
                <button type="button" onClick={() => chooseOffering(pending)}>
                  تغییر ارائه
                </button>
                <button
                  type="button"
                  className="session-secondary"
                  onClick={() => P(null)}
                >
                  انصراف
                </button>
              </div>
            )}
            <p className="session-help">
              فضای پیشنهادی ارائه قابل تغییر است؛ ظرفیت، نوع فضا و تجهیزات در
              بررسی کنترل می‌شوند.
            </p>
          </section>
          <section>
            <div className="session-section-heading">
              <span>۲</span>
              <h3>تاریخ و زمان جلسه</h3>
            </div>
            <div className="session-two">
              <PersianDateField
                label="تاریخ جلسه"
                value={value.date}
                min={year.startsOn}
                max={year.endsOn}
                onChange={(date) => edit({ date })}
              />
              <label>
                نوع ساعت آموزشی
                <select
                  value={value.lessonKind}
                  onChange={(e) =>
                    edit({ lessonKind: e.target.value as Input["lessonKind"] })
                  }
                >
                  <option value="theory">نظری</option>
                  <option value="practical">عملی</option>
                </select>
              </label>
              <label>
                ساعت آغاز جلسه
                <input
                  type="time"
                  required
                  value={clock(value.startMinute)}
                  onChange={(e) => {
                    const [h, m] = e.target.value.split(":").map(Number);
                    edit({ startMinute: h * 60 + m });
                  }}
                />
              </label>
              <label>
                ساعت پایان جلسه
                <input
                  type="time"
                  required
                  disabled={value.endMinute === 1440}
                  value={value.endMinute === 1440 ? "" : clock(value.endMinute)}
                  onChange={(e) => {
                    const [h, m] = e.target.value.split(":").map(Number);
                    edit({ endMinute: h * 60 + m });
                  }}
                />
              </label>
            </div>
            <label className="session-toggle">
              <input
                type="checkbox"
                checked={value.endMinute === 1440}
                onChange={(e) =>
                  edit({
                    endMinute: e.target.checked
                      ? 1440
                      : Math.min(1439, value.startMinute + 60),
                  })
                }
              />
              پایان در نیمه‌شب (۲۴:۰۰)
            </label>
          </section>
          <section>
            <div className="session-section-heading">
              <span>۳</span>
              <h3>دبیران جلسه</h3>
            </div>
            {value.offeringId ? (
              <AsyncRecordPicker<Choice>
                label="افزودن دبیر جلسه"
                endpoint={
                  api +
                  "/options?" +
                  new URLSearchParams({
                    kind: "instructors",
                    yearId: year.id,
                    offeringId: value.offeringId,
                  })
                }
                value=""
                onChange={(item) => {
                  if (value.instructorIds.includes(item.id)) return;
                  T((old) => [...old, item]);
                  edit({ instructorIds: [...value.instructorIds, item.id] });
                }}
              />
            ) : (
              <p className="session-empty-inline">
                ابتدا ارائهٔ درس را انتخاب کنید تا دبیران مجاز آن نمایش داده
                شوند.
              </p>
            )}
            <ul className="session-teachers">
              {teachers.map((teacher) => (
                <li key={teacher.id}>
                  <div>
                    <strong>{teacher.title}</strong>
                    <small>{teacher.detail}</small>
                  </div>
                  <button
                    type="button"
                    className="session-secondary"
                    onClick={() => {
                      T((old) => old.filter((item) => item.id !== teacher.id));
                      edit({
                        instructorIds: value.instructorIds.filter(
                          (id) => id !== teacher.id,
                        ),
                      });
                    }}
                    aria-label={"حذف " + teacher.title + " از جلسه"}
                  >
                    حذف
                  </button>
                </li>
              ))}
            </ul>
            <p className="session-help">
              هر دبیر به‌اندازهٔ کل مدت جلسه در سقف تدریس محاسبه می‌شود؛ ساعت درس
              فقط یک‌بار شمرده می‌شود.
            </p>
          </section>
          <section>
            <label>
              یادداشت برنامه‌ریزی
              <textarea
                value={value.note}
                rows={3}
                maxLength={6000}
                onChange={(e) => edit({ note: e.target.value })}
              />
            </label>
            <label className="session-toggle">
              <input
                type="checkbox"
                checked={value.enabled}
                onChange={(e) => edit({ enabled: e.target.checked })}
              />
              در بررسی تداخل و ساعتِ سایر پیش‌نویس‌ها لحاظ شود
            </label>
            <label>
              دلیل ثبت یا تغییر جلسه
              <textarea
                value={reason}
                rows={2}
                maxLength={3000}
                onChange={(e) => {
                  Reason(e.target.value);
                  D(true);
                  request.current = null;
                }}
                required
                placeholder="علت ایجاد یا تغییر این پیش‌نویس را برای تاریخچه بنویسید"
              />
            </label>
          </section>
        </fieldset>
        <footer className="session-editor-footer">
          <p role="status">
            {error ||
              "ذخیرهٔ پیش‌نویس دارای مانع مجاز است؛ مانع‌ها پیش از انتشار باید برطرف شوند."}
          </p>
          {canManage &&
            (stale ? (
              <button type="button" onClick={() => softReload()}>
                بازخوانی اطلاعات
              </button>
            ) : (
              <button type="submit" disabled={busy || checking}>
                {busy ? "در حال ذخیره…" : "ذخیرهٔ پیش‌نویس"}
              </button>
            ))}
        </footer>
      </form>
      <ReportPanel
        report={report}
        stale={!!report && reportKey !== fingerprint}
        busy={checking || busy}
        error={checkError}
        onCheck={check}
      />
    </div>
  );
}
