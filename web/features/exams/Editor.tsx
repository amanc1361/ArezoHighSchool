"use client";
import { useSoftReload } from "../workspace/SoftReload";
import { normalizeDigits } from "../../lib/locale";
import { useRef, useState, useEffect, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import type { components } from "../identity/schema";
import { PersianDateTimeField } from "../../components/forms/PersianDateTimeField";
import { QuestionPicker } from "./QuestionPicker";
import { AudiencePicker } from "./AudiencePicker";
import { Assembly } from "./Assembly";
import { Sections, RulesFields, MarkingFields } from "./BuilderFields";
import { ExamPreview } from "./Preview";
type M = components["schemas"];
type Panel =
  "settings" | "sections" | "questions" | "rules" | "marking" | "preview";
const empty: M["ExamContent"] = {
  yearId: "",
  classes: [],
  offerings: [],
  title: "",
  instructions: "",
  opensLocal: "",
  closesLocal: "",
  minutes: 30,
  groups: [],
  users: [],
  questions: [],
};
export function ExamEditor({
  center,
  options,
  canAuthor,
  initial,
}: {
  center: string;
  options: M["ExamOptions"];
  canAuthor: boolean;
  initial?: M["ExamPreview"];
}) {
  const softReload = useSoftReload();
  const router = useRouter(),
    [content, C] = useState(initial?.content ?? empty),
    [saved, S] = useState(initial),
    [tab, T] = useState<Panel>(initial ? "preview" : "settings"),
    [message, M] = useState(""),
    [busy, B] = useState(false),
    [stale, X] = useState(false),
    [dirty, D] = useState(false);
  const request = useRef<string | null>(null);
  const stepHeading = useRef<HTMLHeadingElement>(null);
  const previousStep = useRef(tab);
  useEffect(() => {
    if (previousStep.current !== tab) stepHeading.current?.focus();
    previousStep.current = tab;
  }, [tab]);
  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (dirty) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirty]);
  function edit(patch: Partial<M["ExamContent"]>) {
    C((old) => {
      const next = { ...old, ...patch };
      if (patch.questions) {
        const ids = new Set(patch.questions.map((q) => q.id));
        next.sections = next.sections?.map((s) => ({
          ...s,
          questions: s.questions.filter((id) => ids.has(id)),
        }));
        if (!Object.hasOwn(patch, "selectionPlan"))
          next.selectionPlan = undefined;
      }
      return next;
    });
    D(true);
    request.current = null;
    M("");
  }
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    B(true);
    M("");
    if (!request.current) request.current = crypto.randomUUID();
    const body: M["ExamCommand"] = {
      requestId: request.current,
      expectedRevision: saved?.revision ?? 0,
      content,
    };
    try {
      const r = await fetch(
        "/api/centers/" +
          encodeURIComponent(center) +
          "/exams" +
          (saved ? "/" + saved.id : ""),
        {
          method: saved ? "PUT" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
      );
      if (!r.ok) {
        M((await r.json()).message);
        X(r.status === 409);
        return;
      }
      const result: M["ExamPreview"] = await r.json();
      S(result);
      C(result.content);
      D(false);
      request.current = null;
      T("preview");
      M("پیش‌نویس ذخیره شد.");
      if (!saved)
        router.replace(
          "/workspace/" + encodeURIComponent(center) + "/exams/" + result.id,
        );
      else router.refresh();
    } catch {
      M("تأیید ذخیره دریافت نشد. برای تلاش مجدد همان دکمه را بزنید.");
    } finally {
      B(false);
    }
  }
  function published(result: M["ExamPreview"]) {
    S(result);
    C(result.content);
    D(false);
    router.refresh();
  }
  if (saved?.publishedAt) return <ExamPreview value={saved} center={center} />;
  return (
    <div className="exam-editor exam-builder">
      <div className="exam-editor-top">
        <p>
          {saved
            ? "پیش‌نویس ذخیره‌شده · نسخهٔ " + saved.revision.toLocaleString("fa")
            : "آزمون جدید"}
          {dirty ? " · تغییرات ذخیره نشده" : ""}
        </p>
        <div className="exam-tabs" role="group" aria-label="مراحل ساخت آزمون">
          {(
            [
              ["settings", "۱. مشخصات و مخاطبان"],
              ["sections", "۲. بخش‌بندی"],
              ["questions", "۳. انتخاب سؤال"],
              ["rules", "۴. قوانین شرکت"],
              ["marking", "۵. نمره و نتیجه"],
              ["preview", "۶. پیش‌نمایش انتشار"],
            ] as const
          ).map(([key, title]) => (
            <button
              type="button"
              aria-pressed={tab === key}
              aria-current={tab === key ? "step" : undefined}
              disabled={key === "preview" && (!saved || dirty)}
              onClick={() => T(key)}
              key={key}
            >
              {title}
            </button>
          ))}
        </div>
      </div>
      {tab === "preview" && saved && !dirty ? (
        <ExamPreview value={saved} center={center} onPublished={published} />
      ) : (
        <form onSubmit={save} noValidate aria-label="ساخت آزمون">
          <h2 tabIndex={-1} ref={stepHeading} className={tab === "settings" ? "ui-visually-hidden" : "exam-current-step"}>
            {
              {
                settings: "مشخصات آموزشی",
                sections: "بخش‌بندی",
                questions: "سؤال‌های آزمون",
                rules: "قوانین شرکت",
                marking: "نمره و نتیجه",
                preview: "بازبینی",
              }[tab]
            }
          </h2>
          <fieldset disabled={busy || stale}>
            <legend className="visually-hidden">ویرایش پیش‌نویس آزمون</legend>
            {tab === "settings" && (
              <div className="exam-editor-settings">
                  <section className="exam-section exam-settings-fields">
                    <h2>مشخصات آزمون</h2>
                    <div className="exam-title-fields">
                      <label>
                        عنوان آزمون
                        <input
                          required
                          maxLength={500}
                          value={content.title}
                          onChange={(e) => edit({ title: e.target.value })}
                          placeholder="مثلاً مبانی رنگ و ترکیب‌بندی"
                        />
                      </label>
                      <label>
                        مدت آزمون، دقیقه
                        <input
                          inputMode="numeric"
                          min={1}
                          max={1440}
                          required
                          value={content.minutes}
                          onChange={(e) =>
                            edit({
                              minutes: Number(normalizeDigits(e.target.value)),
                            })
                          }
                        />
                      </label>
                    </div>
                    <div className="exam-time-grid">
                      <PersianDateTimeField
                        compact
                        label="آغاز دسترسی"
                        value={content.opensLocal}
                        onChange={(opensLocal) => edit({ opensLocal })}
                      />
                      <PersianDateTimeField
                        compact
                        label="پایان دسترسی"
                        value={content.closesLocal}
                        onChange={(closesLocal) => edit({ closesLocal })}
                      />
                    </div>
                    <p className="exam-time-note">منطقهٔ زمانی <bdi>{options.timezone}</bdi> · پایان دسترسی بر مدت آزمون اولویت دارد.</p>
                    <details className="exam-instructions exam-instructions-edit">
                      <summary>راهنمای داوطلب{content.instructions.trim() ? " · وارد شده" : " · اختیاری"}</summary>
                      <label>
                        <span className="ui-visually-hidden">راهنمای داوطلب</span>
                        <textarea
                          rows={3}
                          maxLength={12000}
                          value={content.instructions}
                          onChange={(e) => edit({ instructions: e.target.value })}
                        />
                      </label>
                    </details>
                  </section>
                <AudiencePicker
                  center={center}
                  content={content}
                  change={edit}
                  disabled={busy || stale}
                />
              </div>
            )}
            {tab === "sections" && <Sections content={content} change={edit} />}
            {tab === "rules" && (
              <RulesFields center={center} content={content} change={edit} />
            )}
            {tab === "marking" && (
              <MarkingFields content={content} change={edit} />
            )}
            {tab === "questions" && (
              <Assembly
                center={center}
                selected={content.questions}
                plan={content.selectionPlan}
                draft={content.assemblyDraft}
                onDraft={(assemblyDraft) => edit({ assemblyDraft })}
                disabled={busy || stale}
                apply={(questions, selectionPlan) =>
                  edit({ questions, selectionPlan })
                }
              />
            )}
            {tab === "questions" && (
              <div className="exam-question-stage">
                <QuestionPicker
                  canAuthor={canAuthor}
                  center={center}
                  selected={content.questions}
                  change={(questions) => edit({ questions })}
                  disabled={busy || stale}
                />
                <aside className="exam-order">
                  <h2>ترتیب ارائه · {content.questions.length.toLocaleString("fa")} سؤال</h2>
                  <p>انتخاب‌ها با نسخهٔ مشخص ذخیره می‌شوند.</p>
                  {content.questions.map((q, i) => (
                    <div key={q.id}>
                      <strong>سؤال {(i + 1).toLocaleString("fa")}</strong>
                      <small>نسخهٔ {q.version.toLocaleString("fa")}</small>
                      <div>
                        <button
                          type="button"
                          aria-label={
                            "بالا بردن سؤال " + (i + 1).toLocaleString("fa")
                          }
                          disabled={i === 0}
                          onClick={() => {
                            const next = [...content.questions];
                            [next[i - 1], next[i]] = [next[i], next[i - 1]];
                            edit({ questions: next });
                          }}
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          aria-label={
                            "پایین بردن سؤال " + (i + 1).toLocaleString("fa")
                          }
                          disabled={i === content.questions.length - 1}
                          onClick={() => {
                            const next = [...content.questions];
                            [next[i + 1], next[i]] = [next[i], next[i + 1]];
                            edit({ questions: next });
                          }}
                        >
                          ↓
                        </button>
                        <button
                          type="button"
                          aria-label={
                            "حذف سؤال " + (i + 1).toLocaleString("fa")
                          }
                          onClick={() =>
                            edit({
                              questions: content.questions.filter(
                                (item) => item.id !== q.id,
                              ),
                            })
                          }
                        >
                          ×
                        </button>
                      </div>
                    </div>
                  ))}
                </aside>
              </div>
            )}
          </fieldset>
          <div className="exam-save-bar">
            <p role="status">
              {message ||
                "پیش از انتشار، پیش‌نویس را ذخیره و نتیجه را بررسی کنید."}
            </p>
            <div>
              {tab !== "preview" && (
                <button
                  type="button"
                  className="exam-secondary"
                  disabled={tab === "marking" && (!saved || dirty)}
                  onClick={() =>
                    T(
                      (
                        {
                          settings: "sections",
                          sections: "questions",
                          questions: "rules",
                          rules: "marking",
                          marking: "preview",
                          preview: "preview",
                        } as const
                      )[tab],
                    )
                  }
                >
                  مرحلهٔ بعد ←
                </button>
              )}
              <button disabled={busy || stale}>
                {busy ? "در حال ذخیره…" : "ذخیره و پیش‌نمایش"}
              </button>
            </div>
            {stale && (
              <button type="button" onClick={() => softReload()}>
                بازخوانی آزمون
              </button>
            )}
          </div>
        </form>
      )}
    </div>
  );
}
